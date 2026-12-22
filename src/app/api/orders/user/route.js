import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';
import { syncPendingOrdersWithRazorpay } from '@/lib/confirm-order-payment';
import { isOrderProductPaid } from '@/lib/shipping-constants';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get('email');

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const ordersSnapshot = await adminDb
      .collection('orders')
      .where('customer_email', '==', email)
      .get();

    let orders = [];
    ordersSnapshot.forEach((doc) => {
      orders.push({
        id: doc.id,
        ...doc.data(),
      });
    });

    // Automatically reconcile any unconfirmed orders for this customer against Razorpay
    // so /account never falsely displays "PAYMENT PENDING" after a captured payment.
    const hasPending = orders.some((o) => !isOrderProductPaid(o));
    if (hasPending) {
      try {
        const razorpay = getRazorpayClient();
        if (razorpay) {
          const syncRes = await syncPendingOrdersWithRazorpay({
            adminDb,
            razorpay,
            orders,
            sendEmail: true,
          });
          orders = syncRes.orders;
        }
      } catch (syncErr) {
        console.warn('User order Razorpay sync skipped:', syncErr.message);
      }
    }

    // Sort descending by created_at
    orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return NextResponse.json(
      { success: true, orders },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    console.error('Error fetching user orders:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500 });
  }
}
