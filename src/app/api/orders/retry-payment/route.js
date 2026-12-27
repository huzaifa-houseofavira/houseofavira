import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { requireUser, isAdminClaims } from '@/lib/auth-server';
import { PRODUCT_PAYMENT_STATUS } from '@/lib/shipping-constants';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';
import {
  getAllRazorpayOrderIdsForDoc,
  syncPendingOrdersWithRazorpay,
} from '@/lib/confirm-order-payment';

export async function POST(request) {
  try {
    const authResult = await requireUser(request);
    if (!authResult.ok) return authResult.response;

    const { orderId } = await request.json();

    if (!orderId) {
      return NextResponse.json(
        { success: false, message: 'Order ID is required.' },
        { status: 400 }
      );
    }

    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    const orderRef = adminDb.collection('orders').doc(orderId);
    const orderDoc = await orderRef.get();

    if (!orderDoc.exists) {
      return NextResponse.json(
        { success: false, message: 'Order not found.' },
        { status: 404 }
      );
    }

    const data = orderDoc.data();
    const callerEmail = authResult.user.email?.trim().toLowerCase();
    const orderEmail = data.customer_email?.trim().toLowerCase();
    const isOwner =
      (data.customer_id && data.customer_id === authResult.user.uid) ||
      (callerEmail && orderEmail && callerEmail === orderEmail);

    if (!isOwner && !isAdminClaims(authResult.user)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You do not own this order.' },
        { status: 403 }
      );
    }

    if (data.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED) {
      return NextResponse.json({
        success: true,
        already_paid: true,
        order_id: orderDoc.id,
        db_order_id: orderDoc.id,
        message: 'Your payment has already been confirmed.',
      });
    }

    if (
      data.product_payment_status !== PRODUCT_PAYMENT_STATUS.PENDING &&
      data.product_payment_status !== PRODUCT_PAYMENT_STATUS.FAILED
    ) {
      return NextResponse.json(
        { success: false, message: 'Order is not pending payment.' },
        { status: 400 }
      );
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { success: false, message: 'Razorpay is not configured on the server.' },
        { status: 503 }
      );
    }

    // Critical safeguard: verify against Razorpay BEFORE creating a new retry order
    // so customers who already paid via UPI/mobile are confirmed rather than double-charged.
    const orderObj = { id: orderDoc.id, ...data };
    const syncResult = await syncPendingOrdersWithRazorpay({
      adminDb,
      razorpay,
      orders: [orderObj],
      sendEmail: true,
    });

    const syncedOrder = syncResult.orders[0];
    if (
      syncResult.syncedCount > 0 ||
      syncedOrder?.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED
    ) {
      return NextResponse.json({
        success: true,
        already_paid: true,
        order_id: syncedOrder.id,
        db_order_id: syncedOrder.id,
        message: 'Your payment was already received and your order is now confirmed!',
      });
    }

    const existingIds = getAllRazorpayOrderIdsForDoc(data);
    const amountInPaise = Math.max(100, Math.round(data.payable_amount * 100));

    const razorpayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: 'INR',
      receipt: orderId,
    });

    const mergedIds = [...new Set([...existingIds, razorpayOrder.id])];
    await orderRef.update({
      razorpay_order_id: razorpayOrder.id,
      razorpay_order_ids: FieldValue.arrayUnion(...mergedIds),
      updated_at: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      db_order_id: orderId,
      order_id: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      customer_info: {
        name: data.customer_name,
        email: data.customer_email,
        phone: data.customer_phone,
      },
    });
  } catch (error) {
    console.error('Retry Payment Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to retry payment.' },
      { status: 500 }
    );
  }
}
