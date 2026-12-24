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

export function normalizePaymentLinkUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function extractPaymentLinkCode(url) {
  const norm = normalizePaymentLinkUrl(url);
  if (!norm) return '';
  const parts = norm.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

export function extractPaymentLinkPaymentInfo(paymentLink, fallbackAmount = 0) {
  if (!paymentLink) {
    return { paid: false, amountPaid: 0, razorpayPaymentId: null };
  }
  const paid = paymentLink.status === 'paid';
  const amountPaid =
    Number(paymentLink.amount_paid) > 0
      ? Number(paymentLink.amount_paid) / 100
      : Number(paymentLink.amount) > 0
        ? Number(paymentLink.amount) / 100
        : Number(fallbackAmount) || 0;
  const payments = Array.isArray(paymentLink.payments) ? paymentLink.payments : [];
  const capturedPayment =
    payments.find((p) => p?.status === 'captured') || payments[0] || null;
  return {
    paid,
    amountPaid,
    razorpayPaymentId: capturedPayment?.payment_id || null,
  };
}

/**
 * Fetches recent Razorpay payment links across pages (up to maxPages * 100 links).
 */
export async function fetchAllRecentPaymentLinks(razorpay, { maxPages = 3 } = {}) {
  if (!razorpay) return [];
  const allLinks = [];
  const seenIds = new Set();

  for (let page = 0; page < maxPages; page++) {
    const count = 100;
    const skip = page * count;
    let res = null;
    try {
      res = await razorpay.paymentLink.all({ count, skip });
    } catch (err) {
      if (page === 0) {
        // Fallback if Razorpay rejects count=100 on an older API tier
        res = await razorpay.paymentLink.all({ count: 50, skip: 0 }).catch(() => null);
      } else {
        console.warn(`fetchAllRecentPaymentLinks page ${page} failed:`, err.message);
      }
    }

    const batch = Array.isArray(res)
      ? res
      : Array.isArray(res?.payment_links)
        ? res.payment_links
        : Array.isArray(res?.items)
          ? res.items
          : [];

    if (batch.length === 0) break;

    for (const link of batch) {
      if (link?.id && !seenIds.has(link.id)) {
        seenIds.add(link.id);
        allLinks.push(link);
      }
    }

    if (batch.length < count) break;
  }

  return allLinks;
}

/**
 * Indexes Razorpay payment links by ID, reference_id, short_url, short code, and notes.order_id.
 * Paid links take precedence over unpaid duplicates for non-ID keys.
 */
export function indexPaymentLinks(links = []) {
  const byId = new Map();
  const byRef = new Map();
  const byShortUrl = new Map();
  const byShortCode = new Map();
  const byOrderId = new Map();

  const putPreferPaid = (map, key, link) => {
    if (!key) return;
    const existing = map.get(key);
    if (!existing || (existing.status !== 'paid' && link.status === 'paid')) {
      map.set(key, link);
    }
  };

  for (const link of links) {
    if (!link?.id) continue;
    byId.set(link.id, link);

    if (link.reference_id) {
      putPreferPaid(byRef, String(link.reference_id).trim(), link);
    }
    if (link.short_url) {
      putPreferPaid(byShortUrl, normalizePaymentLinkUrl(link.short_url), link);
      putPreferPaid(byShortCode, extractPaymentLinkCode(link.short_url), link);
    }
    if (link.notes?.order_id) {
      putPreferPaid(byOrderId, String(link.notes.order_id).trim(), link);
    }
  }

  return { byId, byRef, byShortUrl, byShortCode, byOrderId };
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
  paymentLinkUrl = null,
  allowRelink = false,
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
      !allowRelink &&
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
    if (razorpayPaymentId && (!invoiceData.razorpay_payment_id || allowRelink)) {
      invoiceUpdates.razorpay_payment_id = razorpayPaymentId;
    }
    if (paymentLinkId && (!invoiceData.payment_link_id || allowRelink)) {
      invoiceUpdates.payment_link_id = paymentLinkId;
    }
    if (paymentLinkUrl && (!invoiceData.payment_link_url || allowRelink)) {
      invoiceUpdates.payment_link_url = paymentLinkUrl;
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
      if (!orderData.shipping_invoice_id) {
        orderUpdates.shipping_invoice_id = invoiceSnap.id;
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
        orderData = { ...orderData, ...orderUpdates };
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
          razorpayPaymentId:
            txResult.invoiceData?.razorpay_payment_id || razorpayPaymentId || null,
          invoice: { id: txResult.invoiceId, ...txResult.invoiceData },
          order: txResult.orderData ? { id: orderId, ...txResult.orderData } : null,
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
 * still appears under Paid Invoices, including previously sent links matched by link ID,
 * invoice number (reference_id), short URL, or order ID.
 */
export async function syncPendingShippingInvoices({
  adminDb,
  razorpay,
  invoices = [],
  limit = 0,
  sendEmail = false,
}) {
  if (!adminDb || !Array.isArray(invoices) || invoices.length === 0) {
    return { syncedCount: 0, invoices };
  }

  const allCandidates = invoices.filter(
    (inv) =>
      !isInvoicePaid(inv) &&
      inv.invoice_status !== INVOICE_STATUS.CANCELLED &&
      (inv.payment_link_id || inv.invoice_number || inv.payment_link_url || inv.order_id)
  );
  const candidates = limit > 0 ? allCandidates.slice(0, limit) : allCandidates;

  if (candidates.length === 0) {
    return { syncedCount: 0, invoices };
  }

  // Batch-read linked orders (Firestore getAll supports up to 100-500 refs safely; chunk at 100)
  const orderIds = [...new Set(candidates.map((inv) => inv.order_id).filter(Boolean))];
  const ordersById = new Map();
  for (let i = 0; i < orderIds.length; i += 100) {
    const orderRefs = orderIds.slice(i, i + 100).map((id) => adminDb.collection('orders').doc(id));
    const orderDocs = await adminDb.getAll(...orderRefs).catch(() => []);
    for (const snap of orderDocs) {
      if (snap.exists) {
        ordersById.set(snap.id, snap.data());
      }
    }
  }

  // Prefetch recent Razorpay payment links once so previously sent links match fast
  let linkIndex = null;
  if (razorpay) {
    const recentLinks = await fetchAllRecentPaymentLinks(razorpay, { maxPages: 3 }).catch(() => []);
    linkIndex = indexPaymentLinks(recentLinks);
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
          let matchedLinkId = inv.payment_link_id || null;
          let matchedLinkUrl = inv.payment_link_url || null;
          let allowRelink = false;

          if (razorpay) {
            let paymentLink = null;
            if (inv.payment_link_id && linkIndex?.byId.has(inv.payment_link_id)) {
              paymentLink = linkIndex.byId.get(inv.payment_link_id);
            }

            // If missing or unpaid in recent cache, try matching by invoice number or short URL
            if (!paymentLink || paymentLink.status !== 'paid') {
              const byRef = inv.invoice_number
                ? linkIndex?.byRef.get(String(inv.invoice_number).trim())
                : null;
              const byUrl = inv.payment_link_url
                ? linkIndex?.byShortUrl.get(normalizePaymentLinkUrl(inv.payment_link_url))
                : null;
              const byOrder = !inv.payment_link_id && inv.order_id
                ? linkIndex?.byOrderId.get(String(inv.order_id).trim())
                : null;

              const altLink = [byRef, byUrl, byOrder].find((l) => l && l.status === 'paid');
              if (altLink) {
                paymentLink = altLink;
                if (!inv.payment_link_id || inv.payment_link_id !== altLink.id) {
                  allowRelink = true;
                }
              }
            }

            // Fall back to direct Razorpay fetch for older payment_link_id not in top 300
            if (!paymentLink && inv.payment_link_id) {
              paymentLink = await razorpay.paymentLink.fetch(inv.payment_link_id);
            }

            if (paymentLink) {
              const info = extractPaymentLinkPaymentInfo(paymentLink, inv.amount_due);
              if (info.paid) {
                paidViaRazorpay = true;
                paidAmount = info.amountPaid;
                razorpayPaymentId = info.razorpayPaymentId;
                matchedLinkId = paymentLink.id;
                matchedLinkUrl = paymentLink.short_url || matchedLinkUrl;
              }
            }
          }

          const paidOnOrder =
            linkedOrder?.shipping_payment_status === SHIPPING_PAYMENT_STATUS.PAID ||
            linkedOrder?.order_status === ORDER_STATUS.SHIPPING_PAID;

          if (paidViaRazorpay || paidOnOrder) {
            const confirmRes = await confirmShippingInvoicePayment({
              adminDb,
              invoiceId: inv.id,
              paymentLinkId: matchedLinkId,
              paymentLinkUrl: matchedLinkUrl,
              allowRelink,
              amountPaid: paidAmount ?? linkedOrder?.shipping_paid_amount ?? inv.amount_due,
              razorpayPaymentId,
              manual: !paidViaRazorpay && paidOnOrder,
              // Bulk admin table sync keeps sendEmail=false; single-customer self-healing enables sendEmail
              sendEmail,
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
