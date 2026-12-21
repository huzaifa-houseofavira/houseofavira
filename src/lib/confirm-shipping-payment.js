import Razorpay from 'razorpay';
import {
  getCurrencyForCountry,
  INVOICE_STATUS,
  INVOICE_PAYMENT_STATUS,
  SHIPPING_PAYMENT_STATUS,
  ORDER_STATUS,
  isInvoicePaid,
} from './shipping-constants.js';
import { sendShippingPaymentReceivedEmail } from './email-service.js';

/**
 * Returns a configured Razorpay client when API credentials are available, or null otherwise.
 */
export function getRazorpayClient() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return null;
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

const POST_SHIPPING_PAID_STATUSES = new Set([
  ORDER_STATUS.PROCESSING,
  ORDER_STATUS.SHIPPED,
  ORDER_STATUS.DELIVERED,
]);

/**
 * Atomically marks a shipping invoice as paid and syncs its linked order inside a Firestore transaction.
 * Safe against concurrent `/api/shipping/verify-payment`, `/api/razorpay/webhook`, manual admin confirmation,
 * and Razorpay reconciliation syncs.
 */
export async function confirmShippingInvoicePayment({
  adminDb,
  invoiceId = null,
  paymentLinkId = null,
  amountPaid = null,
  razorpayPaymentId = null,
  manual = false,
  sendEmail = true,
}) {
  if (!adminDb) {
    throw new Error('Firebase Admin not initialized');
  }

  const invoicesRef = adminDb.collection('shipping_invoices');
  const ordersRef = adminDb.collection('orders');

  const txResult = await adminDb.runTransaction(async (t) => {
    let invoiceSnap = null;

    if (invoiceId) {
      const candidate = await t.get(invoicesRef.doc(invoiceId));
      if (candidate.exists) {
        invoiceSnap = candidate;
      }
    }

    if (!invoiceSnap && paymentLinkId) {
      const qSnap = await t.get(
        invoicesRef.where('payment_link_id', '==', paymentLinkId).limit(1)
      );
      if (!qSnap.empty) {
        invoiceSnap = qSnap.docs[0];
      }
    }

    if (!invoiceSnap || !invoiceSnap.exists) {
      return { status: 'NOT_FOUND' };
    }

    const invoiceData = invoiceSnap.data();

    if (
      paymentLinkId &&
      invoiceData.payment_link_id &&
      invoiceData.payment_link_id !== paymentLinkId
    ) {
      return { status: 'MISMATCH' };
    }

    // Read linked order before performing any writes
    let orderSnap = null;
    if (invoiceData.order_id) {
      orderSnap = await t.get(ordersRef.doc(invoiceData.order_id));
    }

    const now = new Date().toISOString();
    const resolvedAmount =
      Number(amountPaid) > 0
        ? Number(amountPaid)
        : Number(invoiceData.amount_paid) > 0
          ? Number(invoiceData.amount_paid)
          : Number(invoiceData.amount_due) || 0;

    const alreadyPaid = isInvoicePaid(invoiceData);
    const targetPaymentStatus = manual
      ? INVOICE_PAYMENT_STATUS.MANUAL_CONFIRMED
      : INVOICE_PAYMENT_STATUS.PAID;

    // Update or backfill invoice fields cleanly
    const invoiceUpdates = {};
    if (invoiceData.invoice_status !== INVOICE_STATUS.PAID) {
      invoiceUpdates.invoice_status = INVOICE_STATUS.PAID;
    }
    if (!alreadyPaid) {
      invoiceUpdates.payment_status = targetPaymentStatus;
      invoiceUpdates.paid_at = invoiceData.paid_at || now;
    } else if (
      invoiceData.payment_status !== INVOICE_PAYMENT_STATUS.PAID &&
      invoiceData.payment_status !== INVOICE_PAYMENT_STATUS.MANUAL_CONFIRMED
    ) {
      invoiceUpdates.payment_status = targetPaymentStatus;
    }
    if (!invoiceData.paid_at) {
      invoiceUpdates.paid_at = now;
    }
    if (!(Number(invoiceData.amount_paid) > 0) && resolvedAmount > 0) {
      invoiceUpdates.amount_paid = resolvedAmount;
    }
    if (razorpayPaymentId && !invoiceData.razorpay_payment_id) {
      invoiceUpdates.razorpay_payment_id = razorpayPaymentId;
    }

    const lockAgeMs = invoiceData.payment_received_email_lock_at
      ? Date.now() - Date.parse(invoiceData.payment_received_email_lock_at)
      : Infinity;
    const shouldSendEmail =
      sendEmail &&
      !invoiceData.payment_received_email_sent &&
      (!alreadyPaid || lockAgeMs > 20000);

    if (shouldSendEmail) {
      invoiceUpdates.payment_received_email_lock_at = now;
    }

    if (Object.keys(invoiceUpdates).length > 0) {
      invoiceUpdates.updated_at = now;
      t.update(invoiceSnap.ref, invoiceUpdates);
    }

    // Update linked order status & shipping payment metadata if not already synced
    let orderData = null;
    if (orderSnap && orderSnap.exists) {
      orderData = orderSnap.data();
      const orderUpdates = {};

      if (!POST_SHIPPING_PAID_STATUSES.has(orderData.order_status)) {
        if (orderData.order_status !== ORDER_STATUS.SHIPPING_PAID) {
          orderUpdates.order_status = ORDER_STATUS.SHIPPING_PAID;
        }
      }
      if (orderData.shipping_payment_status !== SHIPPING_PAYMENT_STATUS.PAID) {
        orderUpdates.shipping_payment_status = SHIPPING_PAYMENT_STATUS.PAID;
      }
      if (!(Number(orderData.shipping_paid_amount) > 0) && resolvedAmount > 0) {
        orderUpdates.shipping_paid_amount = resolvedAmount;
      }
      if (!orderData.shipping_paid_at) {
        orderUpdates.shipping_paid_at = invoiceData.paid_at || now;
      }

      if (Object.keys(orderUpdates).length > 0) {
        orderUpdates.updated_at = now;
        t.update(orderSnap.ref, orderUpdates);
      }
    }

    return {
      status: alreadyPaid ? 'ALREADY_PAID' : 'CONFIRMED',
      invoiceId: invoiceSnap.id,
      invoiceData: { ...invoiceData, ...invoiceUpdates },
      orderData,
      resolvedAmount,
      shouldSendEmail,
    };
  });

  if (
    (txResult.status === 'CONFIRMED' || txResult.status === 'ALREADY_PAID') &&
    txResult.shouldSendEmail
  ) {
    const recipientEmail =
      txResult.orderData?.customer_email || txResult.invoiceData?.customer_email;
    const recipientName =
      txResult.orderData?.customer_name ||
      txResult.invoiceData?.customer_name ||
      recipientEmail;
    const orderId = txResult.invoiceData?.order_id;
    const currency = getCurrencyForCountry(txResult.orderData?.customer_country);

    if (recipientEmail && orderId) {
      try {
        await sendShippingPaymentReceivedEmail({
          customerEmail: recipientEmail,
          customerName: recipientName,
          orderId,
          amount: txResult.resolvedAmount,
          currencySymbol: currency.symbol,
        });
        await invoicesRef
          .doc(txResult.invoiceId)
          .update({
            payment_received_email_sent: true,
            payment_received_email_sent_at: new Date().toISOString(),
          })
          .catch(() => {});
      } catch (emailErr) {
        console.error(
          `Failed to send shipping payment received email for invoice ${txResult.invoiceId}:`,
          emailErr
        );
        await invoicesRef
          .doc(txResult.invoiceId)
          .update({
            payment_received_email_sent: false,
            payment_received_email_error: emailErr.message || 'Unknown email error',
          })
          .catch(() => {});
      }
    }
  }

  return txResult;
}

/**
 * Reconciles unpaid shipping invoices against live Razorpay payment links (and linked order states).
 * Ensures any payment completed on Razorpay without reaching `/shipping-success` or webhook
 * still appears under Paid Invoices.
 */
export async function syncPendingShippingInvoices({ adminDb, razorpay, invoices = [], limit = 40 }) {
  if (!adminDb || !Array.isArray(invoices) || invoices.length === 0) {
    return { syncedCount: 0, invoices };
  }

  const candidates = invoices
    .filter(
      (inv) =>
        !isInvoicePaid(inv) &&
        inv.invoice_status !== INVOICE_STATUS.CANCELLED &&
        (inv.payment_link_id || inv.order_id)
    )
    .slice(0, limit);

  if (candidates.length === 0) {
    return { syncedCount: 0, invoices };
  }

  // Batch-read linked orders to catch any order already marked SHIPPING_PAID
  const orderRefs = candidates
    .map((inv) => inv.order_id)
    .filter(Boolean)
    .map((orderId) => adminDb.collection('orders').doc(orderId));

  const ordersById = new Map();
  if (orderRefs.length > 0) {
    const orderDocs = await adminDb.getAll(...orderRefs).catch(() => []);
    for (const snap of orderDocs) {
      if (snap.exists) {
        ordersById.set(snap.id, snap.data());
      }
    }
  }

  let syncedCount = 0;
  const updatedMap = new Map();
  const CONCURRENCY = 5;

  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const chunk = candidates.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (inv) => {
        try {
          const linkedOrder = inv.order_id ? ordersById.get(inv.order_id) : null;
          let paidViaRazorpay = false;
          let paidAmount = null;
          let razorpayPaymentId = null;

          if (razorpay && inv.payment_link_id) {
            const paymentLink = await razorpay.paymentLink.fetch(inv.payment_link_id);
            if (paymentLink?.status === 'paid') {
              paidViaRazorpay = true;
              paidAmount =
                Number(paymentLink.amount_paid) > 0
                  ? Number(paymentLink.amount_paid) / 100
                  : Number(inv.amount_due) || 0;
              const payments = Array.isArray(paymentLink.payments) ? paymentLink.payments : [];
              razorpayPaymentId = payments[0]?.payment_id || null;
            }
          }

          const paidOnOrder =
            linkedOrder?.shipping_payment_status === SHIPPING_PAYMENT_STATUS.PAID ||
            linkedOrder?.order_status === ORDER_STATUS.SHIPPING_PAID;

          if (paidViaRazorpay || paidOnOrder) {
            const confirmRes = await confirmShippingInvoicePayment({
              adminDb,
              invoiceId: inv.id,
              paymentLinkId: inv.payment_link_id || null,
              amountPaid: paidAmount ?? linkedOrder?.shipping_paid_amount ?? inv.amount_due,
              razorpayPaymentId,
              manual: !paidViaRazorpay && paidOnOrder,
              // Don't send unexpected historical emails during background admin table sync
              sendEmail: false,
            });

            if (confirmRes.status === 'CONFIRMED' || confirmRes.status === 'ALREADY_PAID') {
              syncedCount++;
              updatedMap.set(inv.id, {
                ...inv,
                ...confirmRes.invoiceData,
              });
            }
          }
        } catch (err) {
          console.error(`Failed syncing invoice ${inv.id}:`, err.message);
        }
      })
    );
  }

  const mergedInvoices = invoices.map((inv) => updatedMap.get(inv.id) || inv);
  return { syncedCount, invoices: mergedInvoices };
}
