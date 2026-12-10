import crypto from 'crypto';
import {
  ORDER_STATUS,
  PRODUCT_PAYMENT_STATUS,
  isOfficialOrderId,
} from './shipping-constants.js';

/**
 * Generates a unique non-HOA temporary document ID for unpaid checkouts/drafts.
 * Kept under 40 chars so it can be safely passed as Razorpay's `receipt` field.
 */
export function generateTempOrderId() {
  return `UNPAID_${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
}

/**
 * Finds and reserves the next available `#HOAxxx` order ID inside a Firestore transaction.
 * All reads occur before writes so callers can safely mix it into larger transactions.
 */
export async function reserveNextHoaOrderId(t, adminDb) {
  const ordersRef = adminDb.collection('orders');
  const counterRef = adminDb.collection('counters').doc('orders');
  const counterSnap = await t.get(counterRef);
  let seq = counterSnap.exists ? Number(counterSnap.data().seq) || 0 : 0;

  let finalOrderId = '';
  let targetRef = null;
  for (let attempt = 0; attempt < 25; attempt++) {
    seq += 1;
    const candidateId = `HOA${String(seq).padStart(3, '0')}`;
    const candidateRef = ordersRef.doc(candidateId);
    const existing = await t.get(candidateRef);
    if (!existing.exists) {
      finalOrderId = candidateId;
      targetRef = candidateRef;
      break;
    }
  }

  if (!targetRef) {
    throw new Error('Unable to reserve next HOA order ID.');
  }

  return { seq, finalOrderId, targetRef, counterRef };
}

/**
 * Atomically confirms product payment for an order and assigns an official `#HOAxxx`
 * document ID only once payment is confirmed.
 *
 * Safe against concurrent `/api/verify-payment` and `/api/razorpay/webhook` execution:
 * - Lookup falls back to `razorpay_order_id` if `orderId` was already promoted and deleted.
 * - Sequence increment (`counters/orders`) and document promotion run inside one transaction.
 */
export async function confirmAndAssignOrderId({
  adminDb,
  orderId = null,
  razorpayOrderId = null,
  razorpayPaymentId = null,
  paymentDetails = null,
  blockCancelled = false,
}) {
  if (!adminDb) {
    throw new Error('Database not connected.');
  }

  const ordersRef = adminDb.collection('orders');

  return await adminDb.runTransaction(async (t) => {
    // 1. Locate order document (with fallback to razorpay_order_id on promotion races)
    let docSnap = null;
    if (orderId) {
      const candidate = await t.get(ordersRef.doc(orderId));
      if (candidate.exists) {
        docSnap = candidate;
      }
    }

    if (!docSnap && razorpayOrderId) {
      const qSnap = await t.get(
        ordersRef.where('razorpay_order_id', '==', razorpayOrderId).limit(1)
      );
      if (!qSnap.empty) {
        docSnap = qSnap.docs[0];
      }
    }

    if (!docSnap || !docSnap.exists) {
      return { status: 'NOT_FOUND' };
    }

    const data = docSnap.data();

    // 2. Guards
    if (
      razorpayOrderId &&
      data.razorpay_order_id &&
      data.razorpay_order_id !== razorpayOrderId
    ) {
      return { status: 'MISMATCH' };
    }

    if (blockCancelled && data.order_status === ORDER_STATUS.CANCELLED) {
      return { status: 'CANCELLED' };
    }

    // 3. Idempotency: already confirmed with an official HOA ID
    if (
      data.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED &&
      isOfficialOrderId(docSnap.id)
    ) {
      const backfill = {};
      if (paymentDetails && !data.payment_details) {
        backfill.payment_details = paymentDetails;
      }
      if (razorpayPaymentId && !data.razorpay_payment_id) {
        backfill.razorpay_payment_id = razorpayPaymentId;
      }
      if (Object.keys(backfill).length > 0) {
        backfill.updated_at = new Date().toISOString();
        t.update(docSnap.ref, backfill);
      }

      return {
        status: 'ALREADY_CONFIRMED',
        finalOrderId: docSnap.id,
        orderData: { ...data, ...backfill },
      };
    }

    // 4. Read sequence counter (all reads must precede writes in Firestore transactions)
    const needsPromotion = !isOfficialOrderId(docSnap.id);
    let reservation = null;
    if (needsPromotion) {
      reservation = await reserveNextHoaOrderId(t, adminDb);
    }

    const finalOrderId = reservation ? reservation.finalOrderId : docSnap.id;

    // 5. Build confirmed fields & commit writes
    const now = new Date().toISOString();
    const nextOrderStatus =
      !data.order_status || data.order_status === ORDER_STATUS.PLACED
        ? ORDER_STATUS.PRODUCT_PAID
        : data.order_status;

    const confirmedFields = {
      order_status: nextOrderStatus,
      product_payment_status: PRODUCT_PAYMENT_STATUS.CONFIRMED,
      paid_at: data.paid_at || now,
      updated_at: now,
      confirmation_email_lock_at: now,
    };

    if (razorpayOrderId) confirmedFields.razorpay_order_id = razorpayOrderId;
    if (razorpayPaymentId) confirmedFields.razorpay_payment_id = razorpayPaymentId;
    if (paymentDetails) confirmedFields.payment_details = paymentDetails;

    if (needsPromotion) {
      const promotedData = {
        ...data,
        ...confirmedFields,
        temp_order_id: docSnap.id,
      };
      t.set(reservation.counterRef, { seq: reservation.seq }, { merge: true });
      t.set(reservation.targetRef, promotedData);
      t.delete(docSnap.ref);

      return {
        status: 'CONFIRMED',
        finalOrderId,
        orderData: promotedData,
      };
    } else {
      const updatedData = { ...data, ...confirmedFields };
      t.update(docSnap.ref, confirmedFields);

      return {
        status: 'CONFIRMED',
        finalOrderId,
        orderData: updatedData,
      };
    }
  });
}

/**
 * Sends customer and admin confirmation emails for a newly confirmed order
 * and records delivery status on the final order document.
 */
export async function sendConfirmationEmailsForOrder(adminDb, orderId, orderData) {
  const orderRef = adminDb.collection('orders').doc(orderId);
  try {
    const { sendOrderConfirmationEmail, sendAdminOrderNotificationEmail } = await import(
      './email-service.js'
    );
    const currencySymbol = '₹';

    await sendOrderConfirmationEmail({
      customerEmail: orderData.customer_email,
      customerName: orderData.customer_name,
      orderId,
      items: orderData.items,
      payableAmount: orderData.payable_amount,
      shippingAddress: orderData.shipping_address,
      currencySymbol,
    });

    await sendAdminOrderNotificationEmail({
      orderId,
      customerName: orderData.customer_name,
      customerEmail: orderData.customer_email,
      customerPhone:
        orderData.customer_phone ||
        (orderData.shipping_address && orderData.shipping_address.phone),
      items: orderData.items,
      itemsCount: orderData.items_count,
      payableAmount: orderData.payable_amount,
      currencySymbol,
      shippingAddress: orderData.shipping_address,
    });

    await orderRef.update({
      confirmation_email_sent: true,
      confirmation_email_sent_at: new Date().toISOString(),
    });
  } catch (emailErr) {
    console.error(`Failed to send order emails for ${orderId}:`, emailErr);
    await orderRef.update({
      confirmation_email_sent: false,
      confirmation_email_error: emailErr.message || 'Unknown email error',
    }).catch(() => {});
  }
}
