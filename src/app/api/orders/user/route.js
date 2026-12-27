import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireUser, isAdminClaims } from '@/lib/auth-server';
import {
  getRazorpayClient,
  syncPendingShippingInvoices,
} from '@/lib/confirm-shipping-payment';
import { syncPendingOrdersWithRazorpay } from '@/lib/confirm-order-payment';
import {
  isOrderProductPaid,
  ORDER_STATUS,
  SHIPPING_PAYMENT_STATUS,
} from '@/lib/shipping-constants';

export async function GET(request) {
  try {
    const authResult = await requireUser(request);
    if (!authResult.ok) return authResult.response;

    const { searchParams } = new URL(request.url);
    const requestedEmail = searchParams.get('email')?.trim() || authResult.user.email;

    if (!requestedEmail) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const callerEmail = authResult.user.email?.trim().toLowerCase();
    if (!isAdminClaims(authResult.user) && requestedEmail.toLowerCase() !== callerEmail) {
      return NextResponse.json({ error: 'Forbidden: Cannot access orders for another user' }, { status: 403 });
    }

    const email = requestedEmail;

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

    const razorpay = getRazorpayClient();

    // 1. Automatically reconcile any unconfirmed product payments for this customer against Razorpay
    const hasPendingProduct = orders.some((o) => !isOrderProductPaid(o));
    if (hasPendingProduct && razorpay) {
      try {
        const syncRes = await syncPendingOrdersWithRazorpay({
          adminDb,
          razorpay,
          orders,
          sendEmail: true,
        });
        orders = syncRes.orders;
      } catch (syncErr) {
        console.warn('User order Razorpay sync skipped:', syncErr.message);
      }
    }

    // 2. Also self-heal any invoiced shipping payment completed on Razorpay (e.g. UPI redirect aborted)
    const pendingShippingInvoiceIds = orders
      .filter(
        (o) =>
          o.shipping_invoice_id &&
          o.shipping_payment_status !== SHIPPING_PAYMENT_STATUS.PAID &&
          o.order_status !== ORDER_STATUS.CANCELLED
      )
      .map((o) => o.shipping_invoice_id);

    if (pendingShippingInvoiceIds.length > 0 && razorpay) {
      try {
        const uniqueInvIds = [...new Set(pendingShippingInvoiceIds)].slice(0, 10);
        const invSnaps = await adminDb.getAll(
          ...uniqueInvIds.map((id) => adminDb.collection('shipping_invoices').doc(id))
        );
        const pendingInvoices = invSnaps
          .filter((s) => s.exists)
          .map((s) => ({ id: s.id, ...s.data() }));

        if (pendingInvoices.length > 0) {
          const shipSync = await syncPendingShippingInvoices({
            adminDb,
            razorpay,
            invoices: pendingInvoices,
            sendEmail: true,
          });
          if (shipSync.syncedCount > 0) {
            const updatedInvMap = new Map(shipSync.invoices.map((i) => [i.id, i]));
            orders = orders.map((o) => {
              const updatedInv = o.shipping_invoice_id
                ? updatedInvMap.get(o.shipping_invoice_id)
                : null;
              if (updatedInv && updatedInv.payment_status === 'PAID') {
                return {
                  ...o,
                  order_status:
                    ['PROCESSING', 'SHIPPED', 'DELIVERED'].includes(o.order_status)
                      ? o.order_status
                      : ORDER_STATUS.SHIPPING_PAID,
                  shipping_payment_status: SHIPPING_PAYMENT_STATUS.PAID,
                  shipping_paid_amount: updatedInv.amount_paid || o.shipping_amount_due,
                  shipping_paid_at: updatedInv.paid_at || o.shipping_paid_at,
                };
              }
              return o;
            });
          }
        }
      } catch (shipSyncErr) {
        console.warn('User shipping invoice sync skipped:', shipSyncErr.message);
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
