import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase-admin';
import {
  confirmAndAssignOrderId,
  sendConfirmationEmailsForOrder,
} from '@/lib/confirm-order-payment';

export async function POST(request) {
  try {
    const body = await request.json();
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, db_order_id } = body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !db_order_id) {
      return NextResponse.json(
        { success: false, message: 'Missing required payment verification fields.' },
        { status: 400 }
      );
    }

    // Verify signature
    const secret = process.env.RAZORPAY_KEY_SECRET;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(razorpay_order_id + '|' + razorpay_payment_id)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return NextResponse.json(
        { success: false, message: 'Invalid payment signature.' },
        { status: 400 }
      );
    }

    if (!adminDb) {
      throw new Error('Database not connected.');
    }

    // Atomically confirm payment and assign the official #HOA order ID
    const result = await confirmAndAssignOrderId({
      adminDb,
      orderId: db_order_id,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
    });

    if (result.status === 'NOT_FOUND') {
      return NextResponse.json(
        { success: false, message: 'Order not found.' },
        { status: 404 }
      );
    }

    if (result.status === 'MISMATCH') {
      return NextResponse.json(
        { success: false, message: 'Security verification failed: Order mismatch.' },
        { status: 403 }
      );
    }

    // Send confirmation emails only if this call performed the confirmation transition
    if (result.status === 'CONFIRMED') {
      await sendConfirmationEmailsForOrder(adminDb, result.finalOrderId, result.orderData);
    }

    return NextResponse.json({
      success: true,
      message: 'Payment verified successfully.',
      order_id: result.finalOrderId,
      db_order_id: result.finalOrderId,
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to verify payment. Details: ' + (error.message || 'Unknown error') },
      { status: 500 }
    );
  }
}
