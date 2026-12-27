import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-server';
import {
  extractPaymentLinkPaymentInfo,
  fetchAllRecentPaymentLinks,
  getRazorpayClient,
} from '@/lib/confirm-shipping-payment';

// GET /api/shipping/razorpay-links?paid_only=true
// Lists recent Razorpay Payment Links (and recent captured Payments) so admins can verify or match
// payment links already sent to customers.
export async function GET(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { error: 'Razorpay API keys are not configured on the server' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(request.url);
    const paidOnly = searchParams.get('paid_only') === 'true';

    const [links, paymentsRes] = await Promise.all([
      fetchAllRecentPaymentLinks(razorpay, { maxPages: 2 }),
      razorpay.payments.all({ count: 50 }).catch(() => ({ items: [] })),
    ]);

    const formattedLinks = links
      .map((link) => {
        const info = extractPaymentLinkPaymentInfo(link, 0);
        return {
          id: link.id,
          short_url: link.short_url || null,
          reference_id: link.reference_id || null,
          status: link.status || 'unknown',
          paid: info.paid,
          amount: Number(link.amount) > 0 ? Number(link.amount) / 100 : 0,
          amount_paid: info.amountPaid,
          currency: link.currency || 'INR',
          description: link.description || '',
          customer_name: link.customer?.name || null,
          customer_email: link.customer?.email || null,
          customer_contact: link.customer?.contact || null,
          order_id: link.notes?.order_id || null,
          razorpay_payment_id: info.razorpayPaymentId,
          created_at: link.created_at ? new Date(link.created_at * 1000).toISOString() : null,
        };
      })
      .filter((l) => (paidOnly ? l.paid : true))
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

    const paymentItems = Array.isArray(paymentsRes?.items) ? paymentsRes.items : [];
    const recentPayments = paymentItems
      .filter((p) => p.status === 'captured')
      .map((p) => ({
        id: p.id,
        amount: Number(p.amount) > 0 ? Number(p.amount) / 100 : 0,
        currency: p.currency || 'INR',
        status: p.status,
        method: p.method || null,
        email: p.email || null,
        contact: p.contact || null,
        description: p.description || '',
        order_id: p.notes?.order_id || null,
        created_at: p.created_at ? new Date(p.created_at * 1000).toISOString() : null,
      }));

    return NextResponse.json({
      success: true,
      paymentLinks: formattedLinks,
      recentPayments,
    });
  } catch (error) {
    console.error('Error fetching Razorpay links:', error);
    return NextResponse.json(
      { error: 'Failed to fetch Razorpay payment records', details: error.message },
      { status: 500 }
    );
  }
}
