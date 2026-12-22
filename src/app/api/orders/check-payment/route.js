import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { PRODUCT_PAYMENT_STATUS } from '@/lib/shipping-constants';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';
import { syncPendingOrdersWithRazorpay } from '@/lib/confirm-order-payment';

// POST /api/orders/check-payment
// Fallback recovery endpoint used after mobile UPI switches, modal dismissals,
// or transient network failures on /api/verify-payment.
export async function POST(request) {
  try {
    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    const { db_order_id } = await request.json().catch(() => ({}));
    if (!db_order_id) {
      return NextResponse.json(
        { success: false, message: 'Missing order ID.' },
        { status: 400 }
      );
    }

    const ordersRef = adminDb.collection('orders');
    let orderDoc = await ordersRef.doc(db_order_id).get();

    if (!orderDoc.exists) {
      const qTemp = await ordersRef.where('temp_order_id', '==', db_order_id).limit(1).get();
      if (!qTemp.empty) {
        orderDoc = qTemp.docs[0];
      }
    }

    if (!orderDoc.exists) {
      return NextResponse.json(
        { success: true, confirmed: false, order_id: null },
        { status: 200 }
      );
    }

    const data = orderDoc.data();
    if (data.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED) {
      return NextResponse.json({
        success: true,
        confirmed: true,
        order_id: orderDoc.id,
        db_order_id: orderDoc.id,
      });
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json({
        success: true,
        confirmed: false,
        order_id: orderDoc.id,
      });
    }

    const syncRes = await syncPendingOrdersWithRazorpay({
      adminDb,
      razorpay,
      orders: [{ id: orderDoc.id, ...data }],
      sendEmail: true,
    });

    const resolved = syncRes.orders[0];
    const confirmed = resolved?.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED;

    return NextResponse.json({
      success: true,
      confirmed,
      order_id: confirmed ? resolved.id : orderDoc.id,
      db_order_id: confirmed ? resolved.id : orderDoc.id,
    });
  } catch (error) {
    console.error('Error checking order payment status:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to check payment status.' },
      { status: 500 }
    );
  }
}
