import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  getCurrencyForCountry,
  INVOICE_STATUS,
  isInvoicePaid,
} from '@/lib/shipping-constants';
import {
  sendShippingInvoiceEmail,
  sendShippingPaymentReceivedEmail,
} from '@/lib/email-service';

// POST /api/shipping/invoices/[invoiceId]/send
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

    const { invoiceId } = await params;

    // 1. Fetch the invoice
    const invoiceRef = adminDb.collection('shipping_invoices').doc(invoiceId);
    const invoiceDoc = await invoiceRef.get();

    if (!invoiceDoc.exists) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      );
    }

    const invoiceData = invoiceDoc.data();

    // Prevent sending cancelled invoices; allow sending both unpaid bills and paid receipts
    if (invoiceData.invoice_status === INVOICE_STATUS.CANCELLED) {
      return NextResponse.json(
        { error: 'Cannot send a cancelled invoice' },
        { status: 400 }
      );
    }

    // 2. Fetch the linked order to get customer_country for currency
    if (!invoiceData.order_id) {
      return NextResponse.json(
        { error: 'Invoice has no linked order' },
        { status: 400 }
      );
    }

    const orderDoc = await adminDb
      .collection('orders')
      .doc(invoiceData.order_id)
      .get();

    if (!orderDoc.exists) {
      return NextResponse.json(
        { error: 'Linked order not found' },
        { status: 404 }
      );
    }

    const orderData = orderDoc.data();
    const currency = getCurrencyForCountry(orderData.customer_country);
    const fullInvoice = { id: invoiceId, ...invoiceData };
    const fullOrder = { id: invoiceData.order_id, ...orderData };
    const paid = isInvoicePaid(invoiceData);
    const now = new Date().toISOString();
    const updatePayload = {
      sent_at: now,
      updated_at: now,
    };

    // 3. Send the official House of Avira bill (paid receipt or pending shipping invoice)
    if (paid) {
      await sendShippingPaymentReceivedEmail({
        customerEmail: orderData.customer_email || invoiceData.customer_email,
        customerName: orderData.customer_name || invoiceData.customer_name || orderData.customer_email,
        orderId: invoiceData.order_id,
        amount: Number(invoiceData.amount_paid) > 0 ? invoiceData.amount_paid : invoiceData.amount_due,
        currencySymbol: currency.symbol,
        razorpayPaymentId: invoiceData.razorpay_payment_id || null,
        invoice: fullInvoice,
        order: fullOrder,
      });
      updatePayload.payment_received_email_sent = true;
      updatePayload.payment_received_email_sent_at = now;
    } else {
      await sendShippingInvoiceEmail({
        customerEmail: orderData.customer_email || invoiceData.customer_email,
        customerName: orderData.customer_name || invoiceData.customer_name || orderData.customer_email,
        orderId: invoiceData.order_id,
        shippingAmount: invoiceData.amount_due,
        dueDate: invoiceData.due_date,
        batchRef: invoiceData.batch_name || invoiceData.batch_ref || null,
        currencySymbol: currency.symbol,
        paymentLinkUrl: invoiceData.payment_link_url,
        invoice: fullInvoice,
        order: fullOrder,
      });

      // Only transition to SENT if currently in DRAFT status
      if (invoiceData.invoice_status === INVOICE_STATUS.DRAFT) {
        updatePayload.invoice_status = INVOICE_STATUS.SENT;
      }
    }

    await invoiceRef.update(updatePayload);

    // 5. Return success
    return NextResponse.json({
      success: true,
      message: paid
        ? 'Official paid bill sent successfully'
        : invoiceData.invoice_status === INVOICE_STATUS.DRAFT
          ? 'Official invoice bill sent successfully'
          : 'Official invoice bill resent successfully',
    });
  } catch (error) {
    console.error('Error sending invoice email:', error);
    return NextResponse.json(
      { error: 'Failed to send invoice email', details: error.message },
      { status: 500 }
    );
  }
}
