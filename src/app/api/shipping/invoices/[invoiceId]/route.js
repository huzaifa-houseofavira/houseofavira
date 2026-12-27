import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  INVOICE_STATUS,
  ORDER_STATUS,
  isInvoicePaid,
} from '@/lib/shipping-constants';
import { confirmShippingInvoicePayment } from '@/lib/confirm-shipping-payment';

// GET /api/shipping/invoices/[invoiceId]
export async function GET(request, { params }) {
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

    const invoiceDoc = await adminDb
      .collection('shipping_invoices')
      .doc(invoiceId)
      .get();

    if (!invoiceDoc.exists) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        invoice: { id: invoiceDoc.id, ...invoiceDoc.data() },
      },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    console.error('Error fetching invoice:', error);
    return NextResponse.json(
      { error: 'Failed to fetch invoice', details: error.message },
      { status: 500 }
    );
  }
}

// PATCH /api/shipping/invoices/[invoiceId]
export async function PATCH(request, { params }) {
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
    const body = await request.json();
    const { action } = body;

    if (!action) {
      return NextResponse.json(
        { error: 'Missing required field: action' },
        { status: 400 }
      );
    }

    const invoiceRef = adminDb.collection('shipping_invoices').doc(invoiceId);
    const invoiceDoc = await invoiceRef.get();

    if (!invoiceDoc.exists) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      );
    }

    const invoiceData = invoiceDoc.data();
    const now = new Date().toISOString();

    switch (action) {
      // ── Mark Paid ──
      case 'mark_paid': {
        await confirmShippingInvoicePayment({
          adminDb,
          invoiceId,
          amountPaid: invoiceData.amount_due,
          manual: true,
          sendEmail: true,
        });

        return NextResponse.json({
          success: true,
          message: 'Invoice marked as paid',
        });
      }

      // ── Mark Overdue ──
      case 'mark_overdue': {
        await invoiceRef.update({
          invoice_status: INVOICE_STATUS.OVERDUE,
          updated_at: now,
        });

        return NextResponse.json({
          success: true,
          message: 'Invoice marked as overdue',
        });
      }

      // ── Update Due Date ──
      case 'update_due_date': {
        const { due_date } = body;

        if (!due_date) {
          return NextResponse.json(
            { error: 'Missing required field: due_date' },
            { status: 400 }
          );
        }

        await invoiceRef.update({
          due_date,
          updated_at: now,
        });

        return NextResponse.json({
          success: true,
          message: 'Invoice due date updated',
        });
      }

      // ── Cancel ──
      case 'cancel': {
        // Only allow cancellation if invoice is not yet paid
        if (isInvoicePaid(invoiceData)) {
          return NextResponse.json(
            {
              error: 'Cannot cancel a paid invoice. Only unpaid invoices can be cancelled.',
            },
            { status: 400 }
          );
        }

        await invoiceRef.update({
          invoice_status: INVOICE_STATUS.CANCELLED,
          updated_at: now,
        });

        return NextResponse.json({
          success: true,
          message: 'Invoice cancelled',
        });
      }

      default: {
        return NextResponse.json(
          {
            error: `Unknown action: ${action}. Supported actions: mark_paid, mark_overdue, update_due_date, cancel`,
          },
          { status: 400 }
        );
      }
    }
  } catch (error) {
    console.error('Error updating invoice:', error);
    return NextResponse.json(
      { error: 'Failed to update invoice', details: error.message },
      { status: 500 }
    );
  }
}

// DELETE /api/shipping/invoices/[invoiceId]
export async function DELETE(request, { params }) {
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
    const invoiceRef = adminDb.collection('shipping_invoices').doc(invoiceId);
    const invoiceDoc = await invoiceRef.get();

    if (!invoiceDoc.exists) {
      return NextResponse.json(
        { error: 'Invoice not found' },
        { status: 404 }
      );
    }

    const invoiceData = invoiceDoc.data();
    
    // Check if paid
    if (isInvoicePaid(invoiceData)) {
      return NextResponse.json(
        { error: 'Cannot delete a paid invoice.' },
        { status: 400 }
      );
    }

    const batchWrite = adminDb.batch();

    // 1. Reset the linked order
    if (invoiceData.order_id) {
      const orderRef = adminDb.collection('orders').doc(invoiceData.order_id);
      const orderDoc = await orderRef.get();
      if (orderDoc.exists) {
        batchWrite.update(orderRef, {
          shipping_invoice_id: require('firebase-admin/firestore').FieldValue.delete(),
          shipping_payment_link: require('firebase-admin/firestore').FieldValue.delete(),
          shipping_amount_due: require('firebase-admin/firestore').FieldValue.delete(),
          order_status: ORDER_STATUS.IN_BATCH,
          updated_at: new Date().toISOString(),
        });
      }
    }

    // 2. Delete the invoice
    batchWrite.delete(invoiceRef);

    // 3. If this was the last invoice in its batch and batch was INVOICES_GENERATED,
    // revert batch status back to COST_ALLOCATED so the batch isn't trapped locked.
    if (invoiceData.batch_id) {
      const batchRef = adminDb.collection('shipment_batches').doc(invoiceData.batch_id);
      const [batchSnap, remainingInvsSnap] = await Promise.all([
        batchRef.get(),
        adminDb
          .collection('shipping_invoices')
          .where('batch_id', '==', invoiceData.batch_id)
          .get(),
      ]);
      const otherInvs = remainingInvsSnap.docs.filter((d) => d.id !== invoiceId);
      if (
        batchSnap.exists &&
        otherInvs.length === 0 &&
        batchSnap.data().status === 'INVOICES_GENERATED'
      ) {
        batchWrite.update(batchRef, {
          status: 'COST_ALLOCATED',
          updated_at: new Date().toISOString(),
        });
      }
    }

    await batchWrite.commit();

    return NextResponse.json({ success: true, message: 'Invoice deleted successfully.' });
  } catch (error) {
    console.error('Error deleting invoice:', error);
    return NextResponse.json(
      { error: 'Failed to delete invoice', details: error.message },
      { status: 500 }
    );
  }
}
