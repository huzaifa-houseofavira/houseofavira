import Link from 'next/link';
import { Globe } from 'lucide-react';
import { adminDb } from '@/lib/firebase-admin';
import { getCurrencyForCountry, isInvoicePaid } from '@/lib/shipping-constants';
import {
  confirmShippingInvoicePayment,
  extractPaymentLinkPaymentInfo,
  getRazorpayClient,
} from '@/lib/confirm-shipping-payment';
import {
  buildBillViewModel,
  formatBillCurrency,
  INVOICE_ORDER_NOTES,
  SHIPPING_BREAKDOWN_INTRO,
  SHIPPING_BREAKDOWN_NOTE,
  SHIPPING_BREAKDOWN_SECTIONS,
} from '@/lib/shipping-bill';
import InvoicePrintActions from './InvoicePrintActions';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  const { invoiceId } = await params;
  return {
    title: `House of Avira Invoice — ${invoiceId}`,
    description: 'Official itemized order, international shipping, import and delivery invoice from House of Avira.',
    robots: { index: false, follow: false },
  };
}

function SectionPill({ children }) {
  return (
    <div className="mt-5 mb-2.5">
      <span className="inline-block bg-[#EADADA] text-[#1F1717] text-xs font-bold uppercase tracking-wider px-3.5 py-1 rounded-full">
        {children}
      </span>
    </div>
  );
}

export default async function OfficialInvoicePage({ params }) {
  const { invoiceId } = await params;

  if (!adminDb) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-xl p-8 text-center">
          <h1 className="text-lg font-semibold text-gray-900 mb-2">Service Unavailable</h1>
          <p className="text-sm text-gray-500">Unable to load invoice record right now.</p>
        </div>
      </div>
    );
  }

  const invoiceDoc = await adminDb.collection('shipping_invoices').doc(invoiceId).get();
  if (!invoiceDoc.exists) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4 py-16 bg-[#F4F1EE]">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-xl p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-gray-900 mb-2">Invoice Not Found</h1>
          <p className="text-sm text-gray-500 mb-6">
            This invoice reference could not be located or may have been removed.
          </p>
          <Link
            href="/account"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-black text-white text-xs font-semibold uppercase tracking-wider"
          >
            Go to Account
          </Link>
        </div>
      </div>
    );
  }

  let invoiceData = invoiceDoc.data();

  // Live self-heal if customer opens their official bill after paying on Razorpay without browser callback
  if (!isInvoicePaid(invoiceData) && invoiceData.payment_link_id) {
    try {
      const razorpay = getRazorpayClient();
      if (razorpay) {
        const paymentLink = await razorpay.paymentLink.fetch(invoiceData.payment_link_id);
        const info = extractPaymentLinkPaymentInfo(paymentLink, invoiceData.amount_due);
        if (info.paid) {
          const confirmRes = await confirmShippingInvoicePayment({
            adminDb,
            invoiceId: invoiceDoc.id,
            paymentLinkId: paymentLink.id,
            amountPaid: info.amountPaid,
            razorpayPaymentId: info.razorpayPaymentId,
            manual: false,
            sendEmail: true,
          });
          if (confirmRes.invoiceData) {
            invoiceData = confirmRes.invoiceData;
          }
        }
      }
    } catch (syncErr) {
      console.warn('Invoice page live Razorpay sync skipped:', syncErr.message);
    }
  }

  let orderData = null;
  if (invoiceData.order_id) {
    const orderDoc = await adminDb.collection('orders').doc(invoiceData.order_id).get();
    if (orderDoc.exists) {
      orderData = { id: orderDoc.id, ...orderDoc.data() };
    }
  }

  const currency = getCurrencyForCountry(orderData?.customer_country);
  const bill = buildBillViewModel({
    invoice: { id: invoiceDoc.id, ...invoiceData },
    order: orderData,
    currencySymbol: currency.symbol,
  });
  const fmt = (val) => formatBillCurrency(val, bill.currencySymbol);

  return (
    <div className="min-h-screen bg-[#F4F1EE] py-6 sm:py-10 px-3 sm:px-6 print:bg-white print:p-0 [-webkit-print-color-adjust:exact] [print-color-adjust:exact]">
      <InvoicePrintActions
        invoiceNumber={bill.invoiceNumber}
        paid={bill.paid}
        paymentLinkUrl={bill.paymentLinkUrl}
      />

      <article className="max-w-[820px] mx-auto bg-[#FAF9F7] border border-[#E5DED8] rounded-xl shadow-sm px-5 py-7 sm:px-10 sm:py-9 text-[#1A1515] print:max-w-none print:border-0 print:rounded-none print:shadow-none print:px-3 print:py-2">
        {/* Top Star Divider & Brand Header */}
        <div className="flex items-center gap-3 mb-2">
          <div className="flex-1 h-px bg-[#4A4444]" />
          <span className="text-base leading-none text-[#1A1515]">&#10022;</span>
          <div className="flex-1 h-px bg-[#4A4444]" />
        </div>

        <header className="text-center mb-4">
          <h1 className="font-perandory text-3xl sm:text-4xl tracking-[0.14em] uppercase text-[#111111] leading-none">
            HOUSE OF AVIRA
          </h1>
          <p className="text-xs sm:text-sm text-[#4A4444] tracking-wide mt-1">
            bringing your favourite finds closer.
          </p>
        </header>

        {/* Title & Metadata */}
        <div className="mb-3">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-wide text-[#111111] mb-2">
            {bill.paid ? 'INVOICE & PAYMENT RECEIPT' : 'INVOICE'}
          </h2>
          <dl className="grid grid-cols-[125px_12px_1fr] gap-y-1 text-xs sm:text-[13px] leading-snug">
            <dt className="text-[#2D2626]">Invoice Number</dt>
            <dd>:</dd>
            <dd className="font-semibold text-[#111111]">{bill.invoiceNumber}</dd>

            <dt className="text-[#2D2626]">Invoice Date</dt>
            <dd>:</dd>
            <dd className="text-[#111111]">{bill.invoiceDate}</dd>

            <dt className="text-[#2D2626]">Order ID</dt>
            <dd>:</dd>
            <dd className="font-semibold text-[#111111]">{bill.orderId}</dd>

            <dt className="text-[#2D2626]">Customer Name</dt>
            <dd>:</dd>
            <dd className="font-medium text-[#111111]">{bill.customerName}</dd>

            <dt className="text-[#2D2626]">Payment Status</dt>
            <dd>:</dd>
            <dd
              className={`font-bold ${
                bill.paid ? 'text-emerald-700' : 'text-amber-800'
              }`}
            >
              {bill.paymentStatusLabel}
            </dd>

            {bill.razorpayPaymentId && (
              <>
                <dt className="text-[#2D2626]">Payment Ref</dt>
                <dd>:</dd>
                <dd className="font-mono text-xs text-[#111111]">
                  {bill.razorpayPaymentId}
                </dd>
              </>
            )}
          </dl>
        </div>

        <hr className="border-t border-[#4A4444] my-3" />

        {/* 1. PRODUCT DETAILS */}
        {bill.hasProductDetails && (
          <section>
            <SectionPill>1. Product Details</SectionPill>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs sm:text-[13px]">
                <thead>
                  <tr className="bg-[#EFE5E5]">
                    <th className="border border-[#C8BEBC] px-3 py-2 text-left font-bold text-[#1A1515]">
                      Product Description
                    </th>
                    <th className="border border-[#C8BEBC] px-2.5 py-2 text-center font-bold text-[#1A1515] w-14">
                      Qty
                    </th>
                    <th className="border border-[#C8BEBC] px-3 py-2 text-right font-bold text-[#1A1515] whitespace-nowrap">
                      Unit Price
                    </th>
                    <th className="border border-[#C8BEBC] px-3 py-2 text-right font-bold text-[#1A1515] whitespace-nowrap">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bill.lineItems.map((item, idx) => (
                    <tr key={`${item.name}-${idx}`}>
                      <td className="border border-[#C8BEBC] px-3 py-2 text-[#1A1515]">
                        <div className="font-medium">{item.name}</div>
                        {item.variant && (
                          <div className="text-[11px] text-[#6B6161] mt-0.5">
                            {item.variant}
                          </div>
                        )}
                      </td>
                      <td className="border border-[#C8BEBC] px-2.5 py-2 text-center">
                        {item.qty}
                      </td>
                      <td className="border border-[#C8BEBC] px-3 py-2 text-right whitespace-nowrap">
                        {fmt(item.unitPrice)}
                      </td>
                      <td className="border border-[#C8BEBC] px-3 py-2 text-right font-semibold whitespace-nowrap">
                        {fmt(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-1.5 flex flex-col items-end gap-0.5 text-xs sm:text-[13px] pr-2">
              {bill.discountAmount > 0 && (
                <>
                  <div className="flex gap-8 text-[#555555]">
                    <span>Items Subtotal:</span>
                    <span className="w-24 text-right">{fmt(bill.productSubtotal)}</span>
                  </div>
                  <div className="flex gap-8 text-emerald-700">
                    <span>Discount Applied:</span>
                    <span className="w-24 text-right">-{fmt(bill.discountAmount)}</span>
                  </div>
                </>
              )}
              <div className="flex gap-8 font-bold text-[#111111]">
                <span>Product Subtotal{bill.productPaid ? ' (Paid)' : ''}:</span>
                <span className="w-24 text-right">{fmt(bill.netProductTotal)}</span>
              </div>
            </div>
          </section>
        )}

        {/* 2. INTERNATIONAL SHIPPING, IMPORT & DELIVERY */}
        <section>
          <SectionPill>2. International Shipping, Import &amp; Delivery</SectionPill>
          <table className="w-full border-collapse text-xs sm:text-[13px]">
            <tbody>
              <tr>
                <td className="border border-[#C8BEBC] px-3 py-2.5 text-[#1A1515]">
                  Consolidated International Shipping, Import &amp; Delivery Charges
                  {bill.weightKg ? (
                    <span className="text-[11px] text-[#6B6161]">
                      {' '}
                      &bull; Weight: {bill.weightKg} kg
                    </span>
                  ) : null}
                </td>
                <td className="border border-[#C8BEBC] px-3 py-2.5 text-right font-semibold whitespace-nowrap w-28 sm:w-32">
                  {fmt(bill.shippingAmount)}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="mt-1.5 flex justify-end gap-8 text-xs sm:text-[13px] font-bold text-[#111111] pr-2">
            <span>Shipping &amp; Import Subtotal ({bill.paid ? 'Paid' : 'Due Now'}):</span>
            <span className="w-24 text-right">{fmt(bill.shippingAmount)}</span>
          </div>
        </section>

        {/* 3. SHIPPING COST BREAKDOWN */}
        <section className="break-inside-avoid">
          <SectionPill>3. Shipping Cost Breakdown</SectionPill>
          <p className="text-xs italic text-[#2D2626] leading-relaxed mb-3">
            {SHIPPING_BREAKDOWN_INTRO}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-2.5">
            {SHIPPING_BREAKDOWN_SECTIONS.map((section) => (
              <div
                key={section.key}
                className="bg-[#EFECE9] rounded-xl px-4 py-3 text-[#1A1515]"
              >
                <h3 className="text-xs font-bold text-[#111111] mb-1.5">
                  {section.title}
                </h3>
                <ul className="space-y-0.5 text-[11px] leading-[1.45] text-[#2D2626]">
                  {section.items.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <span className="mt-[1px] select-none">&bull;</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <p className="text-[11px] italic text-[#3D3535] leading-relaxed mt-2.5">
            <strong className="not-italic font-bold">Note:</strong>{' '}
            {SHIPPING_BREAKDOWN_NOTE.replace(/^Note:\s*/i, '')}
          </p>
        </section>

        {/* 4. FINAL INVOICE SUMMARY */}
        <section className="mt-4 break-inside-avoid">
          <div className="grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 print:col-span-7">
              <SectionPill>4. Final Invoice Summary</SectionPill>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EFE5E5]">
                    <th className="border border-[#C8BEBC] px-3 py-2 text-left font-bold">
                      Description
                    </th>
                    <th className="border border-[#C8BEBC] px-3 py-2 text-right font-bold whitespace-nowrap">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bill.hasProductDetails && (
                    <tr>
                      <td className="border border-[#C8BEBC] px-3 py-2">
                        Product Subtotal{bill.productPaid ? ' (Paid)' : ''}
                      </td>
                      <td className="border border-[#C8BEBC] px-3 py-2 text-right whitespace-nowrap">
                        {fmt(bill.netProductTotal)}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="border border-[#C8BEBC] px-3 py-2">
                      International Shipping, Import &amp; Delivery
                    </td>
                    <td className="border border-[#C8BEBC] px-3 py-2 text-right whitespace-nowrap">
                      {fmt(bill.shippingAmount)}
                    </td>
                  </tr>
                  <tr className="bg-[#EFE5E5] font-bold text-[#111111]">
                    <td className="border border-[#C8BEBC] px-3 py-2">
                      {bill.paid ? 'TOTAL ORDER VALUE' : 'TOTAL AMOUNT PAYABLE'}
                    </td>
                    <td className="border border-[#C8BEBC] px-3 py-2 text-right whitespace-nowrap">
                      {fmt(bill.grandTotal)}
                    </td>
                  </tr>
                  {bill.productPaid && !bill.paid && (
                    <tr className="bg-amber-50 font-bold text-amber-900">
                      <td className="border border-[#C8BEBC] px-3 py-2">
                        SHIPPING BALANCE DUE NOW
                      </td>
                      <td className="border border-[#C8BEBC] px-3 py-2 text-right whitespace-nowrap">
                        {fmt(bill.shippingPayableNow)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="md:col-span-5 print:col-span-5 md:pt-8 print:pt-8">
              <div className="bg-[#EADADA] rounded-2xl px-4 py-5 text-center">
                <div className="text-sm font-bold text-[#1A1515]">Grand Total:</div>
                <div className="text-3xl font-extrabold text-[#111111] tracking-tight my-1">
                  {fmt(bill.grandTotal)}/-
                </div>
                <div className="text-[11px] font-bold text-[#1A1515]">
                  Amount in Words:
                </div>
                <div className="text-[11px] text-[#2D2626] leading-snug mt-0.5">
                  {bill.grandTotalWords}.
                </div>
                {bill.productPaid && !bill.paid && (
                  <div className="mt-2 pt-2 border-t border-[#D3BDBD] text-[11px] font-bold text-[#5C1D24]">
                    Payable on Shipping Link: {fmt(bill.shippingPayableNow)}/-
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 5. ORDER & DELIVERY INFORMATION */}
        <section className="break-inside-avoid">
          <SectionPill>5. Order &amp; Delivery Information</SectionPill>
          <ul className="space-y-1 text-[11.5px] text-[#2D2626] leading-relaxed mb-4">
            {INVOICE_ORDER_NOTES.map((note) => (
              <li key={note} className="flex items-start gap-2">
                <span className="select-none">&bull;</span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </section>

        <hr className="border-t border-[#4A4444] my-4" />

        {/* Footer */}
        <footer className="text-center">
          <p className="text-xs font-bold tracking-wider uppercase text-[#111111]">
            THANK YOU FOR SHOPPING WITH HOUSE OF AVIRA!
          </p>
          <p className="text-xs italic text-[#4A4444] mt-0.5 mb-3">
            We appreciate your trust and support.
          </p>
          <div className="flex items-center justify-between text-xs text-[#1A1515] pt-1">
            <a
              href="https://www.instagram.com/houseof_avira/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:underline"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-3.5 h-3.5"
              >
                <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
              </svg>
              <span>@houseof_avira</span>
            </a>
            <a
              href="https://houseofavira.shop"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:underline"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>houseofavira.shop</span>
            </a>
          </div>
        </footer>
      </article>
    </div>
  );
}
