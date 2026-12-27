import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  BATCH_STATUS,
  ORDER_STATUS,
  INVOICE_STATUS,
  INVOICE_PAYMENT_STATUS,
  generateInvoiceNumber,
  getCurrencyForCountry,
} from '@/lib/shipping-constants';
import { getRazorpayClient } from '@/lib/confirm-shipping-payment';

function resolveBaseUrl(request) {
  const configuredBase = process.env.NEXT_PUBLIC_BASE_URL?.trim();
  if (configuredBase && !configuredBase.includes('houseofavira.com')) {
    return configuredBase.replace(/\/+$/, '');
  }
  const forwardedHost = request?.headers?.get('x-forwarded-host');
  const host = forwardedHost || request?.headers?.get('host');
  if (host && !host.includes('houseofavira.com') && !host.endsWith('.vercel.app')) {
    const proto = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://houseofavira.shop';
}

// ── POST /api/shipping/batches/[batchId]/generate-invoices — Generate shipping invoices ──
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

    const { batchId } = await params;

    // Parse optional due_date from body
    let dueDate = null;
    try {
      const body = await request.json();
      dueDate = body.due_date || null;
    } catch {
      // No body or invalid JSON — due_date remains null
    }

    // 1. Fetch batch and validate status
    const batchRef = adminDb.collection('shipment_batches').doc(batchId);
    const batchDoc = await batchRef.get();

    if (!batchDoc.exists) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    const batchData = batchDoc.data();

    if (
      batchData.status !== BATCH_STATUS.COST_ALLOCATED &&
      batchData.status !== BATCH_STATUS.INVOICES_GENERATED
    ) {
      return NextResponse.json(
        {
          error: `Cannot generate invoices for batch with status "${batchData.status}". Batch must have status COST_ALLOCATED (allocation must be completed first).`,
        },
        { status: 400 }
      );
    }

    // 2. Fetch allocations for this batch
    const allocationsSnapshot = await adminDb
      .collection('batch_allocations')
      .where('batch_id', '==', batchId)
      .get();

    if (allocationsSnapshot.empty) {
      return NextResponse.json(
        {
          error:
            'No allocations found for this batch. Run allocation first.',
        },
        { status: 400 }
      );
    }

    const allocations = allocationsSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    const now = new Date().toISOString();
    const razorpay = getRazorpayClient();
    if (!razorpay) {
      return NextResponse.json(
        { error: 'Razorpay credentials not configured' },
        { status: 503 }
      );
    }

    let createdCount = 0;
    let skippedCount = 0;

    for (const allocation of allocations) {
      // 3. Check if invoice already exists for this order+batch combo (idempotent)
      const existingInvoiceSnapshot = await adminDb
        .collection('shipping_invoices')
        .where('order_id', '==', allocation.order_id)
        .where('batch_id', '==', batchId)
        .limit(1)
        .get();

      if (!existingInvoiceSnapshot.empty) {
        skippedCount++;
        continue;
      }

      // Fetch order to get customer country & phone
      const orderDoc = await adminDb.collection('orders').doc(allocation.order_id).get();
      const orderData = orderDoc.exists ? orderDoc.data() : {};
      const currency = getCurrencyForCountry(orderData.customer_country || 'india');
      const resolvedPhone =
        orderData.customer_phone ||
        orderData.shipping_address?.phone ||
        allocation.customer_phone ||
        null;

      const invoiceNumber = generateInvoiceNumber();
      const invoiceRef = adminDb.collection('shipping_invoices').doc();

      // Generate Razorpay Payment Link
      let paymentLinkId = null;
      let paymentLinkUrl = null;
      const customerEmail = orderData.customer_email || allocation.customer_email || '';
      const customerName = orderData.customer_name || allocation.customer_name || 'Customer';
      try {
        const amountInPaise = Math.round(Number(allocation.rounded_shipping_amount) * 100);
        if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
          throw new Error(`Invalid invoice amount (${allocation.rounded_shipping_amount}) for order ${allocation.order_id}`);
        }
        const customerPayload = {
          name: customerName,
          email: customerEmail,
        };
        if (resolvedPhone && String(resolvedPhone).replace(/\D/g, '').length >= 10) {
          customerPayload.contact = String(resolvedPhone).trim();
        }
        const paymentLink = await razorpay.paymentLink.create({
          amount: amountInPaise,
          currency: currency.code,
          accept_partial: false,
          reference_id: invoiceNumber,
          description: `Shipping & Import Payment for Order ${allocation.order_id}`,
          customer: customerPayload,
          // Keep notify.email false on DRAFT creation; official itemized House of Avira Bill emails are sent when admin dispatches invoices
          notify: {
            email: false,
            sms: false,
          },
          reminder_enable: false,
          notes: {
            order_id: allocation.order_id,
            batch_id: batchId,
            invoice_id: invoiceRef.id,
            invoice_number: invoiceNumber,
          },
          callback_url: `${resolveBaseUrl(request)}/shipping-success?invoice_id=${invoiceRef.id}`,
          callback_method: 'get',
        });
        paymentLinkId = paymentLink.id;
        paymentLinkUrl = paymentLink.short_url;
      } catch (err) {
        console.error('Error creating Razorpay payment link:', err);
        throw new Error(`Failed to generate payment link for order ${allocation.order_id}: ${err.message}`);
      }

      const invoiceData = {
        invoice_number: invoiceNumber,
        order_id: allocation.order_id,
        batch_id: batchId,
        batch_name: batchData.batch_name || batchId,
        payment_link_id: paymentLinkId,
        payment_link_url: paymentLinkUrl,
        customer_id: orderData.customer_id || allocation.customer_id || null,
        customer_name: customerName,
        customer_email: customerEmail || null,
        customer_phone: resolvedPhone,
        amount_due: allocation.rounded_shipping_amount,
        amount_paid: 0,
        weight_kg: allocation.order_weight ?? null,
        due_date: dueDate,
        invoice_status: INVOICE_STATUS.DRAFT,
        payment_status: INVOICE_PAYMENT_STATUS.NOT_PAID,
        created_at: now,
        updated_at: now,
        sent_at: null,
        paid_at: null,
      };

      // Commit per created invoice immediately after Razorpay link succeeds so no live link can be orphaned
      const perInvoiceBatch = adminDb.batch();
      perInvoiceBatch.set(invoiceRef, invoiceData);
      const orderRef = adminDb.collection('orders').doc(allocation.order_id);
      perInvoiceBatch.update(orderRef, {
        shipping_invoice_id: invoiceRef.id,
        shipping_payment_link: paymentLinkUrl,
        shipping_amount_due: allocation.rounded_shipping_amount,
        order_status: ORDER_STATUS.SHIPPING_INVOICED,
        updated_at: now,
      });
      await perInvoiceBatch.commit();

      createdCount++;
    }

    // 6. Update batch status cleanly once invoices exist
    await batchRef.update({
      status: BATCH_STATUS.INVOICES_GENERATED,
      invoices_generated_at: batchData.invoices_generated_at || now,
      updated_at: now,
    });

    // 7. Return created invoices count
    return NextResponse.json({
      success: true,
      batch_id: batchId,
      invoices_created: createdCount,
      invoices_skipped: skippedCount,
      total_allocations: allocations.length,
    });
  } catch (error) {
    console.error('Error generating invoices:', error);
    return NextResponse.json(
      { error: 'Failed to generate invoices' },
      { status: 500 }
    );
  }
}
