import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { isInvoicePaid } from '@/lib/shipping-constants';
import {
  confirmShippingInvoicePayment,
  getRazorpayClient,
} from '@/lib/confirm-shipping-payment';

export async function POST(request) {
  try {
    if (!adminDb) {
      return NextResponse.json(
        { error: 'Firebase Admin not initialized' },
        { status: 500 }
      );
    }

    const { razorpay_payment_id, razorpay_payment_link_id, invoice_id } = await request.json();

    if (!invoice_id && !razorpay_payment_link_id) {
      return NextResponse.json({ error: 'Missing invoice or payment link ID' }, { status: 400 });
    }

    // Locate invoice document
    let invoiceDoc = null;
    if (invoice_id) {
      const candidate = await adminDb.collection('shipping_invoices').doc(invoice_id).get();
      if (candidate.exists) {
        invoiceDoc = candidate;
      }
    }
    if (!invoiceDoc && razorpay_payment_link_id) {
      const qSnap = await adminDb
        .collection('shipping_invoices')
        .where('payment_link_id', '==', razorpay_payment_link_id)
        .limit(1)
        .get();
      if (!qSnap.empty) {
        invoiceDoc = qSnap.docs[0];
      }
    }

    if (!invoiceDoc || !invoiceDoc.exists) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    const invoiceData = invoiceDoc.data();
    const linkId = razorpay_payment_link_id || invoiceData.payment_link_id;

    if (
      razorpay_payment_link_id &&
      invoiceData.payment_link_id &&
      invoiceData.payment_link_id !== razorpay_payment_link_id
    ) {
      return NextResponse.json({ error: 'Payment link mismatch' }, { status: 400 });
    }

    // If already paid (e.g. webhook beat client redirect, or user refreshed /shipping-success)
    if (isInvoicePaid(invoiceData)) {
      const res = await confirmShippingInvoicePayment({
        adminDb,
        invoiceId: invoiceDoc.id,
        paymentLinkId: linkId || null,
        razorpayPaymentId: razorpay_payment_id || null,
        manual: false,
        sendEmail: true,
      });
      return NextResponse.json({
        success: true,
        alreadyPaid: true,
        status: res.status,
        invoice_id: invoiceDoc.id,
      });
    }

    if (!linkId) {
      return NextResponse.json({ error: 'Missing Razorpay payment link reference' }, { status: 400 });
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json({ error: 'Razorpay credentials not configured' }, { status: 500 });
    }

    const paymentLink = await razorpay.paymentLink.fetch(linkId);

    if (paymentLink.status !== 'paid') {
      return NextResponse.json({ error: 'Payment is not marked as paid in Razorpay' }, { status: 400 });
    }

    const payments = Array.isArray(paymentLink.payments) ? paymentLink.payments : [];
    const resolvedPaymentId = razorpay_payment_id || payments[0]?.payment_id || null;
    const paidAmount =
      Number(paymentLink.amount_paid) > 0
        ? Number(paymentLink.amount_paid) / 100
        : Number(invoiceData.amount_due) || 0;

    await confirmShippingInvoicePayment({
      adminDb,
      invoiceId: invoiceDoc.id,
      paymentLinkId: linkId,
      amountPaid: paidAmount,
      razorpayPaymentId: resolvedPaymentId,
      manual: false,
      sendEmail: true,
    });

    return NextResponse.json({ success: true, invoice_id: invoiceDoc.id });
  } catch (error) {
    console.error('Error verifying shipping payment:', error);
    return NextResponse.json({ error: 'Payment verification failed' }, { status: 500 });
  }
}
