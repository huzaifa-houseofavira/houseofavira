import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  getRazorpayClient,
  syncPendingShippingInvoices,
} from '@/lib/confirm-shipping-payment';

// GET /api/shipping/invoices?batch_id=&invoice_status=&payment_status=&sync=true
export async function GET(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { error: 'Firebase Admin not initialized' },
        { status: 500 }
      );
    }

    const { searchParams } = request.nextUrl;
    const batchId = searchParams.get('batch_id');
    const invoiceStatus = searchParams.get('invoice_status');
    const paymentStatus = searchParams.get('payment_status');
    const shouldSync = searchParams.get('sync') === 'true';

    let query = adminDb.collection('shipping_invoices');

    // Apply equality filters cleanly, then sort in JS to avoid missing Firestore composite index errors
    if (batchId) {
      query = query.where('batch_id', '==', batchId);
    }
    if (invoiceStatus) {
      query = query.where('invoice_status', '==', invoiceStatus);
    }
    if (paymentStatus) {
      query = query.where('payment_status', '==', paymentStatus);
    }

    const snapshot = await query.get();

    let invoices = snapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

    let syncedCount = 0;
    if (shouldSync && invoices.length > 0) {
      const razorpay = getRazorpayClient();
      const syncRes = await syncPendingShippingInvoices({
        adminDb,
        razorpay,
        invoices,
      });
      invoices = syncRes.invoices;
      syncedCount = syncRes.syncedCount;
    }

    return NextResponse.json(
      { invoices, syncedCount },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    console.error('Error fetching shipping invoices:', error);
    return NextResponse.json(
      { error: 'Failed to fetch shipping invoices', details: error.message },
      { status: 500 }
    );
  }
}
