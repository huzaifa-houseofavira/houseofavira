import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import { INVOICE_STATUS } from '@/lib/shipping-constants';
import {
  confirmShippingInvoicePayment,
  extractPaymentLinkCode,
  extractPaymentLinkPaymentInfo,
  fetchAllRecentPaymentLinks,
  getRazorpayClient,
  indexPaymentLinks,
  normalizePaymentLinkUrl,
} from '@/lib/confirm-shipping-payment';

// POST /api/shipping/invoices/[invoiceId]/verify
// Verifies a customer's shipping invoice live against Razorpay by:
// - blank input (checks existing payment_link_id / invoice_number / payment_link_url / order_id)
// - Razorpay Payment Link ID (plink_...)
// - Razorpay Payment Link Short URL (https://rzp.io/...)
// - Razorpay Payment ID (pay_...)
export async function POST(request, { params }) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { error: 'Firebase Admin not initialized' },
        { status: 500 }
      );
    }

    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { error: 'Razorpay API keys are not configured on the server' },
        { status: 503 }
      );
    }

    const { invoiceId } = await params;
    const invoiceDoc = await adminDb.collection('shipping_invoices').doc(invoiceId).get();

    if (!invoiceDoc.exists) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    const invoiceData = invoiceDoc.data();
    if (invoiceData.invoice_status === INVOICE_STATUS.CANCELLED) {
      return NextResponse.json(
        { error: 'Cannot verify a cancelled invoice' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawInput = String(body.razorpay_input || '').trim();
    const shouldSendEmail = body.send_email !== false;

    let verifiedPaid = false;
    let amountPaid = null;
    let razorpayPaymentId = null;
    let matchedLinkId = invoiceData.payment_link_id || null;
    let matchedLinkUrl = invoiceData.payment_link_url || null;
    let allowRelink = false;
    let razorpayStatus = null;

    if (rawInput.startsWith('pay_')) {
      const payment = await razorpay.payments.fetch(rawInput);
      razorpayStatus = payment?.status || 'unknown';
      if (payment?.status !== 'captured' && payment?.status !== 'authorized') {
        return NextResponse.json(
          {
            error: `Razorpay payment ${rawInput} is not captured yet (live status: ${razorpayStatus}).`,
            razorpay_status: razorpayStatus,
          },
          { status: 400 }
        );
      }
      verifiedPaid = true;
      amountPaid =
        Number(payment.amount) > 0
          ? Number(payment.amount) / 100
          : Number(invoiceData.amount_due) || 0;
      razorpayPaymentId = payment.id;
    } else if (rawInput.startsWith('plink_')) {
      const paymentLink = await razorpay.paymentLink.fetch(rawInput);
      razorpayStatus = paymentLink?.status || 'unknown';
      const info = extractPaymentLinkPaymentInfo(paymentLink, invoiceData.amount_due);
      if (!info.paid) {
        return NextResponse.json(
          {
            error: `Payment link ${rawInput} has not been paid on Razorpay yet (live status: ${razorpayStatus}).`,
            razorpay_status: razorpayStatus,
          },
          { status: 400 }
        );
      }
      verifiedPaid = true;
      amountPaid = info.amountPaid;
      razorpayPaymentId = info.razorpayPaymentId;
      matchedLinkId = paymentLink.id;
      matchedLinkUrl = paymentLink.short_url || matchedLinkUrl;
      allowRelink = true;
    } else {
      // Handle short URL (rzp.io/...) or automatic lookup for this invoice
      const links = await fetchAllRecentPaymentLinks(razorpay, { maxPages: 3 });
      const idx = indexPaymentLinks(links);

      let paymentLink = null;
      if (rawInput) {
        const norm = normalizePaymentLinkUrl(rawInput);
        const code = extractPaymentLinkCode(rawInput);
        paymentLink =
          idx.byShortUrl.get(norm) ||
          idx.byShortCode.get(code) ||
          idx.byRef.get(rawInput) ||
          null;
        allowRelink = true;
      } else {
        if (invoiceData.payment_link_id && idx.byId.has(invoiceData.payment_link_id)) {
          paymentLink = idx.byId.get(invoiceData.payment_link_id);
        }
        if (!paymentLink || paymentLink.status !== 'paid') {
          const candidates = [
            invoiceData.invoice_number
              ? idx.byRef.get(String(invoiceData.invoice_number).trim())
              : null,
            invoiceData.payment_link_url
              ? idx.byShortUrl.get(normalizePaymentLinkUrl(invoiceData.payment_link_url))
              : null,
            invoiceData.payment_link_url
              ? idx.byShortCode.get(extractPaymentLinkCode(invoiceData.payment_link_url))
              : null,
            invoiceData.order_id
              ? idx.byOrderId.get(String(invoiceData.order_id).trim())
              : null,
          ].filter(Boolean);

          const paidCandidate = candidates.find((l) => l.status === 'paid') || candidates[0];
          if (paidCandidate) {
            paymentLink = paidCandidate;
            if (paidCandidate.id !== invoiceData.payment_link_id) {
              allowRelink = true;
            }
          }
        }
        if (!paymentLink && invoiceData.payment_link_id) {
          paymentLink = await razorpay.paymentLink.fetch(invoiceData.payment_link_id);
        }
      }

      if (!paymentLink) {
        return NextResponse.json(
          {
            error: rawInput
              ? `No matching Razorpay Payment Link found for "${rawInput}". Try pasting the exact plink_... or pay_... ID from your Razorpay Dashboard.`
              : 'No matching Razorpay payment link found automatically. Paste the plink_... ID, pay_... ID, or rzp.io link to verify.',
          },
          { status: 404 }
        );
      }

      razorpayStatus = paymentLink.status || 'unknown';
      const info = extractPaymentLinkPaymentInfo(paymentLink, invoiceData.amount_due);
      if (!info.paid) {
        return NextResponse.json(
          {
            error: `Razorpay link ${paymentLink.id} is still unpaid (live status: ${razorpayStatus}).`,
            razorpay_status: razorpayStatus,
            payment_link_id: paymentLink.id,
            short_url: paymentLink.short_url || null,
          },
          { status: 400 }
        );
      }

      verifiedPaid = true;
      amountPaid = info.amountPaid;
      razorpayPaymentId = info.razorpayPaymentId;
      matchedLinkId = paymentLink.id;
      matchedLinkUrl = paymentLink.short_url || matchedLinkUrl;
    }

    if (!verifiedPaid) {
      return NextResponse.json(
        { error: 'Unable to verify payment with Razorpay' },
        { status: 400 }
      );
    }

    const result = await confirmShippingInvoicePayment({
      adminDb,
      invoiceId,
      paymentLinkId: matchedLinkId,
      paymentLinkUrl: matchedLinkUrl,
      allowRelink,
      amountPaid,
      razorpayPaymentId,
      manual: false,
      sendEmail: shouldSendEmail,
    });

    if (result.status === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      status: result.status,
      message:
        result.status === 'ALREADY_PAID'
          ? 'Payment verified against Razorpay (already marked paid)'
          : 'Payment verified against Razorpay and invoice marked paid!',
      invoice: {
        id: invoiceId,
        ...result.invoiceData,
      },
      razorpay: {
        status: razorpayStatus || 'paid',
        payment_link_id: matchedLinkId,
        payment_id: razorpayPaymentId,
        amount_paid: result.resolvedAmount,
      },
    });
  } catch (error) {
    console.error('Error verifying invoice with Razorpay:', error);
    return NextResponse.json(
      {
        error: 'Razorpay verification failed',
        details: error?.error?.description || error.message,
      },
      { status: 500 }
    );
  }
}
