import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase-admin';
import { PRODUCT_PAYMENT_STATUS } from '@/lib/shipping-constants';
import {
  buildPaymentDetails,
  confirmAndAssignOrderId,
  sendConfirmationEmailsForOrder,
} from '@/lib/confirm-order-payment';
import {
  confirmShippingInvoicePayment,
  getRazorpayClient,
} from '@/lib/confirm-shipping-payment';

function verifyWebhookSignature(rawBody, signature, candidateSecrets) {
  if (!signature || !candidateSecrets || candidateSecrets.length === 0) return false;
  const sigBuf = Buffer.from(signature, 'utf8');

  for (const secret of candidateSecrets) {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');
    const expBuf = Buffer.from(expected, 'utf8');
    if (expBuf.length === sigBuf.length && crypto.timingSafeEqual(expBuf, sigBuf)) {
      return true;
    }
  }
  return false;
}

export async function POST(request) {
  try {
    // 1. Get raw body for webhook verification
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');
    const candidateSecrets = [
      process.env.RAZORPAY_WEBHOOK_SECRET,
      process.env.RAZORPAY_KEY_SECRET,
    ].filter(Boolean);

    if (!signature || candidateSecrets.length === 0) {
      console.error('Missing signature or webhook secret');
      return NextResponse.json(
        { success: false, message: 'Invalid configuration or missing signature' },
        { status: 400 }
      );
    }

    // 2. Verify signature
    if (!verifyWebhookSignature(rawBody, signature, candidateSecrets)) {
      console.error('Invalid Razorpay Webhook signature');
      return NextResponse.json(
        { success: false, message: 'Invalid signature' },
        { status: 400 }
      );
    }

    // 3. Parse verified body
    const event = JSON.parse(rawBody);

    // 4. Handle events
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const paymentEntity = event.payload?.payment?.entity || null;
      const orderEntity = event.payload?.order?.entity || null;
      const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id || null;
      const razorpayPaymentId = paymentEntity?.id || null;
      let receiptOrderId = orderEntity?.receipt || null;

      if (!adminDb) {
        throw new Error('Database not connected.');
      }

      if (!razorpayOrderId) {
        return NextResponse.json({
          success: true,
          message: 'Webhook ignored: missing razorpay_order_id',
        });
      }

      // If this payment came from a shipping invoice link without order matching, skip failing
      if (receiptOrderId && String(receiptOrderId).startsWith('SHP-INV-')) {
        return NextResponse.json({
          success: true,
          message: 'Shipping invoice payment handled by payment_link.paid webhook',
        });
      }

      const paymentDetails = buildPaymentDetails(paymentEntity);

      let result = await confirmAndAssignOrderId({
        adminDb,
        razorpayOrderId,
        razorpayPaymentId,
        paymentDetails,
        receiptOrderId,
      });

      // Fallback: fetch order from Razorpay for its receipt if overwritten retry IDs missed
      if (result.status === 'NOT_FOUND') {
        const razorpay = getRazorpayClient();
        if (razorpay) {
          try {
            const fetchedOrd = await razorpay.orders.fetch(razorpayOrderId);
            if (fetchedOrd?.receipt && !String(fetchedOrd.receipt).startsWith('SHP-INV-')) {
              receiptOrderId = fetchedOrd.receipt;
              result = await confirmAndAssignOrderId({
                adminDb,
                razorpayOrderId,
                razorpayPaymentId,
                paymentDetails,
                receiptOrderId,
                allowRelink: true,
              });
            }
          } catch (err) {
            console.warn('Webhook fallback order fetch failed:', err.message);
          }
        }
      }

      if (result.status === 'NOT_FOUND') {
        console.warn(`Webhook: Order with razorpay_order_id ${razorpayOrderId} not found.`);
        return NextResponse.json({
          success: true,
          message: 'Order not found, but webhook received.',
        });
      }

      const { finalOrderId, orderData } = result;
      if (result.status === 'CONFIRMED') {
        console.log(`Webhook: Order ${finalOrderId} confirmed via ${event.event}`);
      } else {
        console.log(`Webhook: Order ${finalOrderId} already confirmed.`);
      }

      const lockAgeMs = orderData.confirmation_email_lock_at
        ? Date.now() - Date.parse(orderData.confirmation_email_lock_at)
        : Infinity;
      const shouldFallbackEmail =
        result.status === 'CONFIRMED' ||
        orderData.confirmation_email_sent === false ||
        (!orderData.confirmation_email_sent && lockAgeMs > 20000);

      if (shouldFallbackEmail) {
        await sendConfirmationEmailsForOrder(adminDb, finalOrderId, orderData);
      }
    } else if (event.event === 'payment.failed') {
      const paymentEntity = event.payload.payment.entity;
      const razorpayOrderId = paymentEntity.order_id;

      if (razorpayOrderId) {
        const ordersRef = adminDb.collection('orders');
        const snapshot = await ordersRef
          .where('razorpay_order_id', '==', razorpayOrderId)
          .get();

        if (!snapshot.empty) {
          const orderDoc = snapshot.docs[0];
          if (orderDoc.data().product_payment_status === PRODUCT_PAYMENT_STATUS.PENDING) {
            await orderDoc.ref.update({
              product_payment_status: PRODUCT_PAYMENT_STATUS.FAILED || 'FAILED',
              updated_at: new Date().toISOString(),
            });
            console.log(`Webhook: Order ${orderDoc.id} marked as failed via payment.failed`);
          }
        }
      }
    } else if (event.event === 'payment_link.paid') {
      const paymentLinkEntity = event.payload.payment_link.entity;
      const razorpayPaymentLinkId = paymentLinkEntity.id;
      const razorpayPaymentId = event.payload.payment?.entity?.id || null;
      const amountPaid =
        Number(paymentLinkEntity.amount_paid) > 0
          ? Number(paymentLinkEntity.amount_paid) / 100
          : null;

      let confirmRes = await confirmShippingInvoicePayment({
        adminDb,
        paymentLinkId: razorpayPaymentLinkId,
        amountPaid,
        razorpayPaymentId,
        manual: false,
        sendEmail: true,
      });

      // Fallback by invoice_number (reference_id) if invoice didn't have matching link ID stored
      if (confirmRes.status === 'NOT_FOUND' && paymentLinkEntity.reference_id) {
        const qInv = await adminDb
          .collection('shipping_invoices')
          .where('invoice_number', '==', String(paymentLinkEntity.reference_id).trim())
          .limit(1)
          .get();
        if (!qInv.empty) {
          confirmRes = await confirmShippingInvoicePayment({
            adminDb,
            invoiceId: qInv.docs[0].id,
            paymentLinkId: razorpayPaymentLinkId,
            paymentLinkUrl: paymentLinkEntity.short_url || null,
            allowRelink: true,
            amountPaid,
            razorpayPaymentId,
            manual: false,
            sendEmail: true,
          });
        }
      }

      if (confirmRes.status === 'CONFIRMED') {
        console.log(
          `Webhook: Shipping Invoice ${confirmRes.invoiceId} marked as PAID via payment_link.paid`
        );
      } else if (confirmRes.status === 'ALREADY_PAID') {
        console.log(
          `Webhook: Shipping Invoice ${confirmRes.invoiceId} already marked as PAID, skipping update.`
        );
      } else {
        console.warn(`Webhook: Invoice with payment_link_id ${razorpayPaymentLinkId} not found.`);
      }
    }

    return NextResponse.json({ success: true, message: 'Webhook processed' });
  } catch (error) {
    console.error('Webhook processing error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
