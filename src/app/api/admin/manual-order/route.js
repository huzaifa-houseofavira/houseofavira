import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  ORDER_STATUS,
  PRODUCT_PAYMENT_STATUS,
  WEIGHT_STATUS,
} from '@/lib/shipping-constants';
import { generateTempOrderId, reserveNextHoaOrderId } from '@/lib/confirm-order-payment';

export async function POST(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const orderData = await request.json();
    
    if (!adminDb) {
      return NextResponse.json({ success: false, message: 'Admin DB not initialized' }, { status: 500 });
    }

    const normalizedOrder = {
      ...orderData,
      weight_status: orderData.weight_status || WEIGHT_STATUS.PENDING,
    };

    // Only assign an official #HOA order ID when payment is confirmed
    if (normalizedOrder.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED) {
      if (!normalizedOrder.order_status || normalizedOrder.order_status === ORDER_STATUS.PLACED) {
        normalizedOrder.order_status = ORDER_STATUS.PRODUCT_PAID;
      }
      if (!normalizedOrder.paid_at) {
        normalizedOrder.paid_at = new Date().toISOString();
      }
      const newOrderId = await adminDb.runTransaction(async (t) => {
        const { seq, finalOrderId, targetRef, counterRef } = await reserveNextHoaOrderId(t, adminDb);
        t.set(counterRef, { seq }, { merge: true });
        t.set(targetRef, normalizedOrder);
        return finalOrderId;
      });

      return NextResponse.json({ success: true, orderId: newOrderId });
    }

    // Unpaid manual orders stay on a temporary non-HOA ID until confirmed
    const tempOrderId = generateTempOrderId();
    await adminDb.collection('orders').doc(tempOrderId).set(normalizedOrder);
    return NextResponse.json({ success: true, orderId: tempOrderId });
  } catch (error) {
    console.error("Error creating manual order:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
