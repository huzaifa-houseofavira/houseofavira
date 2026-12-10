import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { PRODUCT_PAYMENT_STATUS } from '@/lib/shipping-constants';
import { generateTempOrderId, reserveNextHoaOrderId } from '@/lib/confirm-order-payment';

export async function POST(request) {
  try {
    const orderData = await request.json();
    
    if (!adminDb) {
      return NextResponse.json({ success: false, message: 'Admin DB not initialized' }, { status: 500 });
    }

    // Only assign an official #HOA order ID when payment is confirmed
    if (orderData.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED) {
      const newOrderId = await adminDb.runTransaction(async (t) => {
        const { seq, finalOrderId, targetRef, counterRef } = await reserveNextHoaOrderId(t, adminDb);
        t.set(counterRef, { seq }, { merge: true });
        t.set(targetRef, orderData);
        return finalOrderId;
      });

      return NextResponse.json({ success: true, orderId: newOrderId });
    }

    // Unpaid manual orders stay on a temporary non-HOA ID until confirmed
    const tempOrderId = generateTempOrderId();
    await adminDb.collection('orders').doc(tempOrderId).set(orderData);
    return NextResponse.json({ success: true, orderId: tempOrderId });
  } catch (error) {
    console.error("Error creating manual order:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
