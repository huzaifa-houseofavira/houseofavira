import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase-admin';
import {
  buildPaymentDetails,
  confirmAndAssignOrderId,
  sendConfirmationEmailsForOrder,
} from '@/lib/confirm-order-payment';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';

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

    // Best-effort enrichment of payment method details & receipt from Razorpay
    let paymentDetails = null;
    let receiptOrderId = null;
    const razorpay = getRazorpayClient();
    if (razorpay) {
      try {
        const paymentEntity = await razorpay.payments.fetch(razorpay_payment_id);
        if (paymentEntity) {
          paymentDetails = buildPaymentDetails(paymentEntity);
        }
      } catch (err) {
        console.warn('verify-payment: could not enrich payment details:', err.message);
      }
      try {
        const rzpOrder = await razorpay.orders.fetch(razorpay_order_id);
        if (rzpOrder?.receipt) {
          receiptOrderId = rzpOrder.receipt;
        }
      } catch {
        // Optional receipt lookup
      }
    }

    // Atomically confirm payment and assign the official #HOA order ID.
    // Cryptographic Razorpay signature above proves authenticity even if retry_order_ids rotated.
    const result = await confirmAndAssignOrderId({
      adminDb,
      orderId: db_order_id,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      paymentDetails,
      receiptOrderId,
      allowRelink: true,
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

    // Send confirmation emails if this call confirmed the order OR if an earlier confirmation failed email
    if (
      result.status === 'CONFIRMED' ||
      (result.status === 'ALREADY_CONFIRMED' && result.orderData?.confirmation_email_sent !== true)
    ) {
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
