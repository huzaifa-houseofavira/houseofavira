import crypto from 'crypto';
import {
  ORDER_STATUS,
  PRODUCT_PAYMENT_STATUS,
  isOfficialOrderId,
  isOrderProductPaid,
} from './shipping-constants.js';
import { getRazorpayClient } from './confirm-shipping-payment.js';

/**
 * Generates a unique non-HOA temporary document ID for unpaid checkouts/drafts.
 * Kept under 40 chars so it can be safely passed as Razorpay's `receipt` field.
 */
export function generateTempOrderId() {
  return `UNPAID_${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
}

/**
 * Extracts normalized receipt/card/UPI payment metadata from a Razorpay Payment entity.
 */
export function buildPaymentDetails(paymentEntity) {
  if (!paymentEntity) return null;
  return {
    method: paymentEntity.method || null,
    bank: paymentEntity.bank || null,
    wallet: paymentEntity.wallet || null,
    vpa: paymentEntity.vpa || null,
    card_last4: paymentEntity.card ? paymentEntity.card.last4 : null,
    card_network: paymentEntity.card ? paymentEntity.card.network : null,
    amount: Number(paymentEntity.amount) > 0 ? Number(paymentEntity.amount) / 100 : null,
  };
}

/**
 * Collects every Razorpay Order ID ever linked to an order doc without duplicates.
 */
export function getAllRazorpayOrderIdsForDoc(orderData) {
  if (!orderData || typeof orderData !== 'object') return [];
  const raw = [
    orderData.razorpay_order_id,
    ...(Array.isArray(orderData.razorpay_order_ids) ? orderData.razorpay_order_ids : []),
  ];
  return [...new Set(raw.map((id) => (id ? String(id).trim() : '')).filter(Boolean))];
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
 * Safe against concurrent `/api/verify-payment`, `/api/razorpay/webhook`, retry flows,
 * and Razorpay reconciliation syncs:
 * - Lookup resolves direct `orderId`, `temp_order_id`, `razorpay_order_id`, `razorpay_order_ids`, or `receiptOrderId`.
 * - Sequence increment (`counters/orders`) and document promotion run inside one transaction.
 */
export async function confirmAndAssignOrderId({
  adminDb,
  orderId = null,
  razorpayOrderId = null,
  razorpayPaymentId = null,
  paymentDetails = null,
  receiptOrderId = null,
  blockCancelled = false,
  allowRelink = false,
}) {
  if (!adminDb) {
    throw new Error('Database not connected.');
  }

  const ordersRef = adminDb.collection('orders');

  return await adminDb.runTransaction(async (t) => {
    // 1. Locate order document across direct ID, temp_order_id, razorpay_order_id, razorpay_order_ids, and receipt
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

    if (!docSnap && razorpayOrderId) {
      const qArr = await t.get(
        ordersRef.where('razorpay_order_ids', 'array-contains', razorpayOrderId).limit(1)
      );
      if (!qArr.empty) {
        docSnap = qArr.docs[0];
      }
    }

    if (!docSnap && orderId) {
      const qTemp = await t.get(
        ordersRef.where('temp_order_id', '==', orderId).limit(1)
      );
      if (!qTemp.empty) {
        docSnap = qTemp.docs[0];
      }
    }

    if (!docSnap && receiptOrderId) {
      const receiptDoc = await t.get(ordersRef.doc(receiptOrderId));
      if (receiptDoc.exists) {
        docSnap = receiptDoc;
      } else {
        const qReceiptTemp = await t.get(
          ordersRef.where('temp_order_id', '==', receiptOrderId).limit(1)
        );
        if (!qReceiptTemp.empty) {
          docSnap = qReceiptTemp.docs[0];
        }
      }
    }

    if (!docSnap || !docSnap.exists) {
      return { status: 'NOT_FOUND' };
    }

    const data = docSnap.data();
    const knownRzpIds = getAllRazorpayOrderIdsForDoc(data);

    // 2. Guards
    if (
      !allowRelink &&
      razorpayOrderId &&
      knownRzpIds.length > 0 &&
      !knownRzpIds.includes(razorpayOrderId)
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
      if (razorpayOrderId && !knownRzpIds.includes(razorpayOrderId)) {
        backfill.razorpay_order_ids = [...knownRzpIds, razorpayOrderId];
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

    const mergedRzpIds = [...new Set([...knownRzpIds, razorpayOrderId].filter(Boolean))];

    const confirmedFields = {
      order_status: nextOrderStatus,
      product_payment_status: PRODUCT_PAYMENT_STATUS.CONFIRMED,
      paid_at: data.paid_at || now,
      updated_at: now,
      confirmation_email_lock_at: now,
    };

    if (mergedRzpIds.length > 0) {
      confirmedFields.razorpay_order_ids = mergedRzpIds;
    }
    if (razorpayOrderId) confirmedFields.razorpay_order_id = razorpayOrderId;
    if (razorpayPaymentId) confirmedFields.razorpay_payment_id = razorpayPaymentId;
    if (paymentDetails) confirmedFields.payment_details = paymentDetails;

    if (needsPromotion) {
      const promotedData = {
        ...data,
        ...confirmedFields,
        temp_order_id: data.temp_order_id || docSnap.id,
      };
      t.set(reservation.counterRef, { seq: reservation.seq }, { merge: true });
      t.set(reservation.targetRef, promotedData);
      t.delete(docSnap.ref);

      return {
        status: 'CONFIRMED',
        finalOrderId,
        promotedFromId: docSnap.id,
        orderData: promotedData,
      };
    } else {
      const updatedData = { ...data, ...confirmedFields };
      t.update(docSnap.ref, confirmedFields);

      return {
        status: 'CONFIRMED',
        finalOrderId,
        promotedFromId: null,
        orderData: updatedData,
      };
    }
  });
}

/**
 * Checks Razorpay live for captured payments on ANY Razorpay Order ID tied to this order.
 */
export async function findCapturedPaymentForOrderIds(razorpay, rzpOrderIds = []) {
  if (!razorpay || !Array.isArray(rzpOrderIds) || rzpOrderIds.length === 0) {
    return null;
  }

  for (const rzpOrderId of rzpOrderIds) {
    try {
      const res = await razorpay.orders.fetchPayments(rzpOrderId);
      const items = Array.isArray(res?.items) ? res.items : [];
      const captured = items.find((p) => p?.status === 'captured');
      if (captured) {
        return {
          razorpayOrderId: rzpOrderId,
          razorpayPaymentId: captured.id,
          paymentDetails: buildPaymentDetails(captured),
          paymentEntity: captured,
        };
      }
    } catch (err) {
      console.warn(`fetchPayments failed for Razorpay order ${rzpOrderId}:`, err.message);
    }
  }

  return null;
}

/**
 * Fetches all recent Razorpay payments & orders (paginated cleanly) so sync & admin verification
 * never lose transactions whose order IDs were overwritten by Retry Payment.
 */
export async function fetchRecentRazorpayProductRecords(razorpay, { maxPages = 5 } = {}) {
  if (!razorpay) {
    return {
      capturedPayments: [],
      ordersById: new Map(),
      ordersByReceipt: new Map(),
      paymentsExhausted: true,
    };
  }

  const fetchPayments = async () => {
    const capturedPayments = [];
    const seenPayIds = new Set();
    let paymentsExhausted = false;

    for (let page = 0; page < maxPages; page++) {
      const res = await razorpay.payments.all({ count: 100, skip: page * 100 }).catch(() => null);
      if (!res) break;
      const items = Array.isArray(res?.items) ? res.items : [];
      for (const p of items) {
        if (p?.id && !seenPayIds.has(p.id)) {
          seenPayIds.add(p.id);
          const desc = String(p.description || '').toLowerCase();
          if (p.status === 'captured' && !desc.includes('shipping')) {
            capturedPayments.push(p);
          }
        }
      }
      if (items.length < 100) {
        paymentsExhausted = true;
        break;
      }
    }
    return { capturedPayments, paymentsExhausted };
  };

  const fetchOrders = async () => {
    const ordersById = new Map();
    const ordersByReceipt = new Map();

    for (let page = 0; page < maxPages; page++) {
      const res = await razorpay.orders.all({ count: 100, skip: page * 100 }).catch(() => null);
      if (!res) break;
      const items = Array.isArray(res?.items) ? res.items : [];
      for (const o of items) {
        if (o?.id) {
          ordersById.set(o.id, o);
          if (o.receipt && !String(o.receipt).startsWith('SHP-INV-')) {
            if (!ordersByReceipt.has(o.receipt)) {
              ordersByReceipt.set(o.receipt, []);
            }
            ordersByReceipt.get(o.receipt).push(o);
          }
        }
      }
      if (items.length < 100) break;
    }
    return { ordersById, ordersByReceipt };
  };

  const [{ capturedPayments, paymentsExhausted }, { ordersById, ordersByReceipt }] =
    await Promise.all([fetchPayments(), fetchOrders()]);

  return { capturedPayments, ordersById, ordersByReceipt, paymentsExhausted };
}

function normalizePhoneTail(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function getOrderMillis(order) {
  if (!order) return 0;
  const raw = order.created_at || order.createdAt;
  if (!raw) return 0;
  if (typeof raw?.toMillis === 'function') return raw.toMillis();
  if (typeof raw?._seconds === 'number') return raw._seconds * 1000;
  const parsed = new Date(raw).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Reconciles pending/unconfirmed product orders against live Razorpay captured payments.
 * Handles direct razorpay_order_id matches, historical razorpay_order_ids array matches,
 * Razorpay receipt matches, AND unclaimed high-confidence (same email + phone + exact amount)
 * matches where Retry Payment overwrote the original razorpay_order_id.
 */
export async function syncPendingOrdersWithRazorpay({
  adminDb,
  razorpay = null,
  orders = [],
  allConfirmedOrders = null,
  sendEmail = true,
  limit = 0,
}) {
  const client = razorpay || getRazorpayClient();
  if (!adminDb || !client || !Array.isArray(orders) || orders.length === 0) {
    return { syncedCount: 0, orders };
  }

  const pendingCandidates = orders.filter(
    (o) => !isOrderProductPaid(o) && o.order_status !== ORDER_STATUS.CANCELLED
  );
  const candidates = limit > 0 ? pendingCandidates.slice(0, limit) : pendingCandidates;

  if (candidates.length === 0) {
    return { syncedCount: 0, orders };
  }

  // Gather confirmed orders to ensure we never reuse a payment already bound to a confirmed order
  let confirmedSet = allConfirmedOrders;
  if (!confirmedSet) {
    const confSnap = await adminDb
      .collection('orders')
      .where('product_payment_status', '==', PRODUCT_PAYMENT_STATUS.CONFIRMED)
      .get()
      .catch(() => ({ docs: [] }));
    confirmedSet = confSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  const claimedPayIds = new Set();
  const claimedRzpOrderIds = new Set();
  for (const c of confirmedSet) {
    if (c.razorpay_payment_id) claimedPayIds.add(c.razorpay_payment_id);
    for (const oid of getAllRazorpayOrderIdsForDoc(c)) {
      claimedRzpOrderIds.add(oid);
    }
  }

  const { capturedPayments, ordersById, ordersByReceipt, paymentsExhausted } =
    await fetchRecentRazorpayProductRecords(client);

  // Exclude shipping-invoice payments identified via Razorpay order receipt
  const nonShippingCaptured = capturedPayments.filter((p) => {
    const rzpOrd = p.order_id ? ordersById.get(p.order_id) : null;
    if (rzpOrd?.receipt && String(rzpOrd.receipt).startsWith('SHP-INV-')) {
      return false;
    }
    return true;
  });

  const capturedByOrderId = new Map();
  for (const p of nonShippingCaptured) {
    if (p.order_id && !capturedByOrderId.has(p.order_id)) {
      capturedByOrderId.set(p.order_id, p);
    }
  }

  let syncedCount = 0;
  const updatedByOriginalId = new Map();

  for (const order of candidates) {
    try {
      const knownIds = getAllRazorpayOrderIdsForDoc(order);
      let matchedPayment = null;
      let allowRelink = false;

      // 1. Direct match across current & historical razorpay_order_ids
      for (const rzpId of knownIds) {
        if (capturedByOrderId.has(rzpId)) {
          matchedPayment = capturedByOrderId.get(rzpId);
          break;
        }
      }

      // 2. Fallback match via Razorpay order receipt (order.id or order.temp_order_id)
      if (!matchedPayment) {
        const receiptOrders = [
          ...(ordersByReceipt.get(order.id) || []),
          ...(order.temp_order_id ? ordersByReceipt.get(order.temp_order_id) || [] : []),
        ];
        for (const ro of receiptOrders) {
          if (capturedByOrderId.has(ro.id)) {
            matchedPayment = capturedByOrderId.get(ro.id);
            allowRelink = true;
            break;
          }
        }
      }

      // 3. Direct Razorpay fetch fallback ONLY for targeted single-user checks OR when payment history exceeded 500 records.
      // Never fire 130+ sequential HTTP requests over abandoned historical drafts during bulk admin sync.
      if (!matchedPayment && knownIds.length > 0 && (!paymentsExhausted || candidates.length <= 5)) {
        const fetched = await findCapturedPaymentForOrderIds(client, knownIds);
        if (fetched?.paymentEntity) {
          matchedPayment = fetched.paymentEntity;
        }
      }

      // 4. High-confidence recovery for legacy overwritten Retry Payment orders:
      // Must be unclaimed, match exact email + exact phone + exact amount (<= ₹1 diff),
      // OR exact email + exact amount within 15 minutes of checkout creation.
      if (!matchedPayment) {
        const orderEmail = String(order.customer_email || '').trim().toLowerCase();
        const orderPhone = normalizePhoneTail(
          order.customer_phone || order.shipping_address?.phone
        );
        const orderAmt = Number(order.payable_amount) || 0;
        const orderTs = getOrderMillis(order);

        if (orderEmail && orderAmt > 0) {
          const candidatesForEmail = nonShippingCaptured.filter((p) => {
            if (claimedPayIds.has(p.id)) return false;
            if (p.order_id && claimedRzpOrderIds.has(p.order_id)) return false;
            const pEmail = String(p.email || '').trim().toLowerCase();
            if (pEmail !== orderEmail) return false;
            const pAmt = Number(p.amount) / 100;
            if (Math.abs(pAmt - orderAmt) > 1) return false;
            const pPhone = normalizePhoneTail(p.contact);
            const pTs = Number(p.created_at) * 1000;
            const within15Min = orderTs > 0 && Math.abs(pTs - orderTs) <= 15 * 60 * 1000;
            const phoneMatches = orderPhone && pPhone && orderPhone === pPhone;
            return phoneMatches && within15Min;
          });

          if (candidatesForEmail.length === 1) {
            matchedPayment = candidatesForEmail[0];
            allowRelink = true;
          }
        }
      }

      if (!matchedPayment) continue;
      if (claimedPayIds.has(matchedPayment.id)) continue;

      const confirmRes = await confirmAndAssignOrderId({
        adminDb,
        orderId: order.id,
        razorpayOrderId: matchedPayment.order_id || null,
        razorpayPaymentId: matchedPayment.id,
        paymentDetails: buildPaymentDetails(matchedPayment),
        allowRelink,
      });

      if (confirmRes.status === 'CONFIRMED' || confirmRes.status === 'ALREADY_CONFIRMED') {
        claimedPayIds.add(matchedPayment.id);
        if (matchedPayment.order_id) claimedRzpOrderIds.add(matchedPayment.order_id);

        if (
          sendEmail &&
          confirmRes.orderData?.customer_email &&
          ((confirmRes.status === 'CONFIRMED' && confirmRes.orderData?.confirmation_email_sent !== true) ||
            confirmRes.orderData?.confirmation_email_sent === false)
        ) {
          await sendConfirmationEmailsForOrder(
            adminDb,
            confirmRes.finalOrderId,
            confirmRes.orderData
          );
        }

        if (confirmRes.status === 'CONFIRMED') {
          syncedCount++;
        }

        updatedByOriginalId.set(order.id, {
          ...order,
          ...confirmRes.orderData,
          id: confirmRes.finalOrderId,
        });
      }
    } catch (err) {
      console.error(`Failed syncing pending order ${order.id}:`, err.message);
    }
  }

  const mergedOrders = orders.map((o) => updatedByOriginalId.get(o.id) || o);
  return { syncedCount, orders: mergedOrders };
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
      productTotal: orderData.product_total,
      discountAmount: orderData.discount_amount,
      couponCode: orderData.coupon_code,
      payableAmount: orderData.payable_amount,
      shippingAddress: orderData.shipping_address,
      currencySymbol,
    });

    let adminEmailSent = false;
    try {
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
      adminEmailSent = true;
    } catch (adminErr) {
      console.warn(`Admin notification email failed for ${orderId}:`, adminErr.message);
    }

    await orderRef.update({
      confirmation_email_sent: true,
      confirmation_email_sent_at: new Date().toISOString(),
      admin_email_sent: adminEmailSent,
    });
  } catch (emailErr) {
    console.error(`Failed to send order emails for ${orderId}:`, emailErr);
    await orderRef.update({
      confirmation_email_sent: false,
      confirmation_email_error: emailErr.message || 'Unknown email error',
    }).catch(() => {});
  }
}
