import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  confirmAndAssignOrderId,
  sendConfirmationEmailsForOrder,
} from '@/lib/confirm-order-payment';

export async function POST(request, { params }) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const { orderId } = await params;
    const body = await request.json().catch(() => ({}));
    const sendEmail = body.send_email !== false;

    if (!orderId) {
      return NextResponse.json(
        { success: false, message: 'Order ID is required.' },
        { status: 400 }
      );
    }

    const result = await confirmAndAssignOrderId({
      adminDb,
      orderId,
      blockCancelled: true,
    });

    if (result.status === 'NOT_FOUND') {
      return NextResponse.json(
        { success: false, message: 'Order not found.' },
        { status: 404 }
      );
    }

    if (result.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, message: 'Cannot confirm payment for a cancelled order.' },
        { status: 409 }
      );
    }

    if (result.status === 'ALREADY_CONFIRMED') {
      return NextResponse.json(
        {
          success: false,
          message: 'Payment has already been confirmed for this order.',
          orderId: result.finalOrderId,
        },
        { status: 409 }
      );
    }

    if (sendEmail && result.orderData?.customer_email) {
      await sendConfirmationEmailsForOrder(adminDb, result.finalOrderId, result.orderData);
    }

    return NextResponse.json({
      success: true,
      orderId: result.finalOrderId,
      message: 'Payment confirmed successfully.',
    });
  } catch (error) {
    console.error('Error confirming payment:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to confirm payment.' },
      { status: 500 }
    );
  }
}
