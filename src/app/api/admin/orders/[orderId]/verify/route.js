import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  ORDER_STATUS,
  PRODUCT_PAYMENT_STATUS,
  isOrderProductPaid,
} from '@/lib/shipping-constants';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';
import {
  buildPaymentDetails,
  confirmAndAssignOrderId,
  fetchRecentRazorpayProductRecords,
  findCapturedPaymentForOrderIds,
  getAllRazorpayOrderIdsForDoc,
  sendConfirmationEmailsForOrder,
  syncPendingOrdersWithRazorpay,
} from '@/lib/confirm-order-payment';

function digits10(val) {
  const d = String(val || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
}

// GET /api/admin/orders/[orderId]/verify
// Lists unclaimed captured Razorpay product payments ranked by likeness to this order
// so admin can match overwritten retry_payment IDs or verify manually.
export async function GET(request, { params }) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { success: false, message: 'Razorpay credentials not configured.' },
        { status: 503 }
      );
    }

    const { orderId } = await params;
    const [orderDoc, confirmedSnap, invoicesSnap] = await Promise.all([
      adminDb.collection('orders').doc(orderId).get(),
      adminDb
        .collection('orders')
        .where('product_payment_status', '==', PRODUCT_PAYMENT_STATUS.CONFIRMED)
        .get(),
      adminDb.collection('shipping_invoices').get(),
    ]);

    if (!orderDoc.exists) {
      return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
    }

    const orderData = orderDoc.data();
    const claimedPayIds = new Set();
    const claimedRzpOrderIds = new Set();

    for (const d of confirmedSnap.docs) {
      const c = d.data();
      if (c.razorpay_payment_id) claimedPayIds.add(c.razorpay_payment_id);
      for (const oid of getAllRazorpayOrderIdsForDoc(c)) {
        claimedRzpOrderIds.add(oid);
      }
    }
    for (const d of invoicesSnap.docs) {
      const inv = d.data();
      if (inv.razorpay_payment_id) claimedPayIds.add(inv.razorpay_payment_id);
    }

    const { capturedPayments, ordersById } = await fetchRecentRazorpayProductRecords(razorpay);

    const orderEmail = String(orderData.customer_email || '').trim().toLowerCase();
    const orderPhone = digits10(orderData.customer_phone || orderData.shipping_address?.phone);
    const orderAmt = Number(orderData.payable_amount) || 0;

    const unmatched = capturedPayments
      .filter((p) => {
        if (claimedPayIds.has(p.id)) return false;
        if (p.order_id && claimedRzpOrderIds.has(p.order_id)) return false;
        const rzpOrd = p.order_id ? ordersById.get(p.order_id) : null;
        if (rzpOrd?.receipt && String(rzpOrd.receipt).startsWith('SHP-INV-')) return false;
        return true;
      })
      .map((p) => {
        const rzpOrd = p.order_id ? ordersById.get(p.order_id) : null;
        const pEmail = String(p.email || '').trim().toLowerCase();
        const pPhone = digits10(p.contact);
        const pAmt = Number(p.amount) / 100;

        let score = 0;
        if (orderEmail && pEmail && orderEmail === pEmail) score += 4;
        if (orderPhone && pPhone && orderPhone === pPhone) score += 3;
        if (orderAmt > 0 && Math.abs(pAmt - orderAmt) <= 1) score += 2;
        if (rzpOrd?.receipt && (rzpOrd.receipt === orderId || rzpOrd.receipt === orderData.temp_order_id)) {
          score += 5;
        }

        return {
          payment_id: p.id,
          razorpay_order_id: p.order_id || null,
          receipt: rzpOrd?.receipt || null,
          amount: pAmt,
          method: p.method || null,
          vpa: p.vpa || null,
          email: p.email || null,
          contact: p.contact || null,
          created_at: p.created_at ? new Date(p.created_at * 1000).toISOString() : null,
          likely_match: score >= 5,
          score,
        };
      })
      .sort((a, b) => b.score - a.score || (b.created_at || '').localeCompare(a.created_at || ''));

    return NextResponse.json({
      success: true,
      payments: unmatched,
    });
  } catch (error) {
    console.error('Error fetching unclaimed Razorpay payments:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch Razorpay payments.' },
      { status: 500 }
    );
  }
}

// POST /api/admin/orders/[orderId]/verify
// Verifies a pending order live against Razorpay by:
// - blank input (auto-checks all linked razorpay_order_ids + receipt + email/phone/amount)
// - pay_... (Razorpay Payment ID)
// - order_... (Razorpay Order ID)
export async function POST(request, { params }) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { success: false, message: 'Razorpay credentials are not configured.' },
        { status: 503 }
      );
    }

    const { orderId } = await params;
    const orderDoc = await adminDb.collection('orders').doc(orderId).get();

    if (!orderDoc.exists) {
      return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
    }

    const orderData = orderDoc.data();
    if (orderData.order_status === ORDER_STATUS.CANCELLED) {
      return NextResponse.json(
        { success: false, message: 'Cannot verify a cancelled order.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawInput = String(body.razorpay_input || '').trim();
    const shouldSendEmail = body.send_email !== false;

    let capturedPayment = null;

    if (rawInput.startsWith('pay_')) {
      const payment = await razorpay.payments.fetch(rawInput);
      if (!payment || payment.status !== 'captured') {
        return NextResponse.json(
          {
            success: false,
            message: `Razorpay payment ${rawInput} is not captured (live status: ${payment?.status || 'unknown'}).`,
          },
          { status: 400 }
        );
      }
      capturedPayment = payment;
    } else if (rawInput.startsWith('order_')) {
      const found = await findCapturedPaymentForOrderIds(razorpay, [rawInput]);
      if (!found?.paymentEntity) {
        const rzpOrd = await razorpay.orders.fetch(rawInput).catch(() => null);
        return NextResponse.json(
          {
            success: false,
            message: `No captured payment found for Razorpay order ${rawInput} (live status: ${rzpOrd?.status || 'unknown'}).`,
          },
          { status: 400 }
        );
      }
      capturedPayment = found.paymentEntity;
    } else {
      // Automatic check using all known Razorpay Order IDs, receipt, and strong email+phone+amount matching
      const syncRes = await syncPendingOrdersWithRazorpay({
        adminDb,
        razorpay,
        orders: [{ id: orderDoc.id, ...orderData }],
        sendEmail: shouldSendEmail,
      });

      const syncedOrder = syncRes.orders[0];
      if (isOrderProductPaid(syncedOrder)) {
        return NextResponse.json({
          success: true,
          message: `Verified with Razorpay! Confirmed as #${syncedOrder.id}.`,
          order: syncedOrder,
        });
      }

      return NextResponse.json(
        {
          success: false,
          message:
            'No captured payment found automatically on linked Razorpay IDs. Paste a pay_... or order_... ID or pick from Unclaimed Captured Payments below.',
        },
        { status: 404 }
      );
    }

    const result = await confirmAndAssignOrderId({
      adminDb,
      orderId: orderDoc.id,
      razorpayOrderId: capturedPayment.order_id || null,
      razorpayPaymentId: capturedPayment.id,
      paymentDetails: buildPaymentDetails(capturedPayment),
      allowRelink: true,
      blockCancelled: true,
    });

    if (result.status === 'NOT_FOUND') {
      return NextResponse.json({ success: false, message: 'Order not found.' }, { status: 404 });
    }

    if (
      shouldSendEmail &&
      result.orderData?.customer_email &&
      (result.status === 'CONFIRMED' || result.orderData?.confirmation_email_sent !== true)
    ) {
      await sendConfirmationEmailsForOrder(adminDb, result.finalOrderId, result.orderData);
    }

    const updatedDoc = await adminDb.collection('orders').doc(result.finalOrderId).get();
    const updatedOrder = updatedDoc.exists
      ? { id: updatedDoc.id, ...updatedDoc.data() }
      : { id: result.finalOrderId, ...result.orderData };

    return NextResponse.json({
      success: true,
      message: `Verified payment ${capturedPayment.id}! Order confirmed as #${result.finalOrderId}.`,
      order: updatedOrder,
    });
  } catch (error) {
    console.error('Error verifying admin order with Razorpay:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.error?.description || error.message || 'Razorpay verification failed.',
      },
      { status: 500 }
    );
  }
}
