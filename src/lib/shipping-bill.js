import {
  INVOICE_PAYMENT_STATUS,
  isInvoicePaid,
  isOrderProductPaid,
  roundCurrency,
} from '@/lib/shipping-constants';

/**
 * International Shipping, Import & Delivery Cost Breakdown sections.
 * Country-neutral phrasing (no origin/destination country names).
 */
export const SHIPPING_BREAKDOWN_INTRO =
  'The consolidated shipping and import fee covers applicable logistics, handling, processing, transportation and statutory charges across the entire delivery process.';

export const SHIPPING_BREAKDOWN_SECTIONS = [
  {
    key: 'A',
    title: 'A. Warehouse & Export Processing',
    items: [
      'International warehouse receiving charges',
      'Warehouse storage charges',
      'Package sorting and segregation',
      'Package consolidation charges',
      'Product inspection and verification',
      'Repacking and protective packaging',
      'Packaging materials and carton charges',
      'Warehouse labour and handling charges',
      'Weighing and volumetric measurement charges',
      'Export documentation and processing',
      'Export customs processing',
      'Origin domestic transportation charges',
    ],
  },
  {
    key: 'B',
    title: 'B. International Transit',
    items: [
      'International air freight charges',
      'Aviation fuel surcharges',
      'Airline cargo handling charges',
      'Airport terminal handling charges',
      'Cargo security screening charges',
      'Airway bill and freight documentation',
      'Transit and cargo handling charges',
    ],
  },
  {
    key: 'C',
    title: 'C. Import & Customs Clearance',
    items: [
      'Destination airport cargo handling charges',
      'Import documentation and processing',
      'Customs broker and clearance charges',
      'Bill of Entry processing charges',
      'Customs examination and inspection charges, if applicable',
      'Basic Customs Duty (BCD)',
      'Social Welfare Surcharge (SWS), if applicable',
      'Integrated GST (IGST)',
      'Other applicable government import levies',
    ],
  },
  {
    key: 'D',
    title: 'D. Domestic Transportation & Final Delivery',
    items: [
      'Airport-to-warehouse transportation',
      'Domestic warehouse receiving and handling',
      'Domestic sorting and segregation',
      'Individual parcel packaging',
      'Domestic courier and transportation charges',
      'Domestic fuel surcharges',
      'Regional logistics and distribution charges',
      'Last-mile delivery charges',
      'Shipment tracking and processing charges',
    ],
  },
];

export const SHIPPING_BREAKDOWN_NOTE =
  'Note: These are potential components of the overall import and delivery cost. Not every shipment attracts every charge separately; some are bundled into freight-forwarder or logistics quotations.';

export const INVOICE_ORDER_NOTES = [
  'Your order will be processed once the applicable payments are completed.',
  'International shipping and import charges are mandatory for order dispatch.',
  'Once your shipment reaches our domestic warehouse and is dispatched, tracking details will be shared with you.',
  'Estimated delivery timelines are subject to logistics and customs processing.',
  'Customers will receive further order updates through our official WhatsApp communication channel.',
];

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one ? `${TENS[ten]} ${ONES[one]}` : TENS[ten];
}

function threeDigitsToWords(n) {
  if (n === 0) return '';
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts = [];
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ');
}

function integerToIndianWords(num) {
  if (num === 0) return 'Zero';

  let n = Math.floor(num);
  const parts = [];

  const crore = Math.floor(n / 10000000);
  if (crore > 0) {
    parts.push(`${integerToIndianWords(crore)} Crore`);
    n %= 10000000;
  }

  const lakh = Math.floor(n / 100000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    n %= 100000;
  }

  const thousand = Math.floor(n / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    n %= 1000;
  }

  if (n > 0) {
    parts.push(threeDigitsToWords(n));
  }

  return parts.join(' ').trim();
}

/**
 * Converts a numeric INR value into words using Indian numbering scale.
 */
export function numberToWordsINR(amount) {
  const safe = Math.max(0, roundCurrency(Number(amount) || 0));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);

  const rupeeText = `${integerToIndianWords(rupees)} ${rupees === 1 ? 'Rupee' : 'Rupees'}`;
  if (paise > 0) {
    const paiseText = `${twoDigitsToWords(paise)} Paise`;
    return `${rupeeText} and ${paiseText} Only`;
  }
  return `${rupeeText} Only`;
}

/**
 * Safely parses Date / ISO string / Firestore Timestamp into a Date instance.
 */
export function parseBillDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value?.toDate === 'function') {
    const d = value.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value?._seconds === 'number') {
    return new Date(value._seconds * 1000);
  }
  if (typeof value?.seconds === 'number') {
    return new Date(value.seconds * 1000);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats date like "21 December 2026".
 */
export function formatBillDate(value, fallback = 'N/A') {
  const date = parseBillDate(value);
  if (!date) return fallback;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Formats currency neatly for bills (omits .00 on whole integers for crisp table alignment).
 */
export function formatBillCurrency(amount, symbol = '₹') {
  const value = roundCurrency(Number(amount) || 0);
  const isWhole = Math.abs(value - Math.round(value)) < 0.001;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${symbol}${formatted}`;
}

/**
 * Builds normalized itemized view-model shared between web printable bills and HTML bill emails.
 */
export function buildBillViewModel({
  invoice = null,
  order = null,
  baseUrl = 'https://houseofavira.shop',
  fallbackShippingAmount = 0,
  fallbackOrderId = null,
  fallbackCustomerName = null,
  fallbackCustomerEmail = null,
  fallbackPaid = false,
  fallbackPaymentLinkUrl = null,
  fallbackDueDate = null,
  fallbackBatchRef = null,
  fallbackRazorpayPaymentId = null,
  currencySymbol = '₹',
} = {}) {
  const cleanBase = String(baseUrl || 'https://houseofavira.shop').replace(/\/+$/, '');
  const invoiceId = invoice?.id || invoice?.invoice_id || order?.shipping_invoice_id || '';
  const invoiceNumber =
    invoice?.invoice_number ||
    (invoiceId ? `HOA-${String(invoiceId).slice(0, 8).toUpperCase()}` : 'HOA-SHIPPING');

  const orderId = invoice?.order_id || order?.id || order?.order_id || fallbackOrderId || 'N/A';
  const customerName =
    order?.customer_name ||
    invoice?.customer_name ||
    fallbackCustomerName ||
    order?.customer_email ||
    invoice?.customer_email ||
    fallbackCustomerEmail ||
    'Valued Customer';
  const customerEmail =
    order?.customer_email || invoice?.customer_email || fallbackCustomerEmail || '';

  const paid = invoice ? isInvoicePaid(invoice) : Boolean(fallbackPaid);
  let paymentStatusLabel = 'Pending';
  if (paid) {
    paymentStatusLabel =
      invoice?.payment_status === INVOICE_PAYMENT_STATUS.MANUAL_CONFIRMED
        ? 'Paid (Confirmed)'
        : 'Paid';
  }

  const rawItems = Array.isArray(order?.items) ? order.items : [];
  let lineItems = [];

  if (rawItems.length > 0) {
    lineItems = rawItems.map((item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = roundCurrency(Number(item.sale_price ?? item.price ?? 0));
      const size = item.selectedSize || item.size || null;
      const color = item.selectedColor || item.color || null;
      const variant = [size ? `Size: ${size}` : null, color ? `Color: ${color}` : null]
        .filter(Boolean)
        .join(' | ');

      return {
        name: item.title || item.name || 'Imported Product',
        variant,
        qty,
        unitPrice,
        total: roundCurrency(unitPrice * qty),
      };
    });
  } else if (order) {
    const fallbackCount = Math.max(1, Number(order.items_count) || 1);
    const fallbackOrderTotal = roundCurrency(
      Number(order.product_total ?? order.payable_amount ?? 0)
    );
    if (fallbackOrderTotal > 0) {
      lineItems = [
        {
          name: `House of Avira Pre-Order (${fallbackCount} ${fallbackCount === 1 ? 'item' : 'items'})`,
          variant: '',
          qty: fallbackCount,
          unitPrice: roundCurrency(fallbackOrderTotal / fallbackCount),
          total: fallbackOrderTotal,
        },
      ];
    }
  }

  const computedItemsSubtotal = roundCurrency(
    lineItems.reduce((sum, item) => sum + item.total, 0)
  );
  const productSubtotal =
    order?.product_total !== undefined && order?.product_total !== null
      ? roundCurrency(Number(order.product_total) || 0)
      : computedItemsSubtotal;
  const discountAmount = roundCurrency(Math.max(0, Number(order?.discount_amount ?? 0)));
  const netProductTotal =
    order?.payable_amount !== undefined && order?.payable_amount !== null
      ? roundCurrency(Number(order.payable_amount) || 0)
      : roundCurrency(Math.max(0, productSubtotal - discountAmount));

  const rawShipping = paid
    ? (invoice?.amount_paid ?? invoice?.amount_due ?? fallbackShippingAmount)
    : (invoice?.amount_due ?? fallbackShippingAmount);
  const shippingAmount = roundCurrency(Math.max(0, Number(rawShipping) || 0));

  const hasProductDetails = lineItems.length > 0 || netProductTotal > 0;
  const productPaid = order ? isOrderProductPaid(order) : false;
  const grandTotal = roundCurrency(netProductTotal + shippingAmount);
  const shippingPayableNow = paid ? 0 : shippingAmount;

  return {
    invoiceId,
    invoiceNumber,
    invoiceDate: formatBillDate(invoice?.created_at || order?.created_at || new Date()),
    dueDate:
      invoice?.due_date || fallbackDueDate
        ? formatBillDate(invoice?.due_date || fallbackDueDate, null)
        : null,
    paidAt: invoice?.paid_at ? formatBillDate(invoice.paid_at, null) : null,
    orderId,
    customerName,
    customerEmail,
    batchRef: invoice?.batch_name || invoice?.batch_ref || fallbackBatchRef || null,
    paid,
    paymentStatusLabel,
    razorpayPaymentId: invoice?.razorpay_payment_id || fallbackRazorpayPaymentId || null,
    paymentLinkUrl: invoice?.payment_link_url || fallbackPaymentLinkUrl || null,
    billUrl: invoiceId ? `${cleanBase}/invoice/${encodeURIComponent(invoiceId)}` : null,
    currencySymbol,
    hasProductDetails,
    productPaid,
    lineItems,
    productSubtotal,
    discountAmount,
    netProductTotal,
    shippingAmount,
    grandTotal,
    grandTotalWords: numberToWordsINR(grandTotal),
    shippingPayableNow,
    shippingAmountWords: numberToWordsINR(shippingAmount),
    weightKg:
      invoice?.weight_kg !== undefined && invoice?.weight_kg !== null
        ? Number(invoice.weight_kg)
        : null,
  };
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSectionPillHtml(title) {
  return `
    <div style="margin: 18px 0 8px 0;">
      <span style="display: inline-block; background-color: #EADADA; color: #1F1717; font-size: 12px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; padding: 5px 14px; border-radius: 999px;">
        ${escapeHtml(title)}
      </span>
    </div>
  `;
}

function renderBreakdownCardHtml(section) {
  const bullets = section.items
    .map(
      (item) => `
      <tr>
        <td style="width: 12px; vertical-align: top; padding: 1.5px 0; color: #2D2626; font-size: 11px; line-height: 1.45;">&bull;</td>
        <td style="vertical-align: top; padding: 1.5px 0; color: #2D2626; font-size: 11px; line-height: 1.45;">${escapeHtml(item)}</td>
      </tr>`
    )
    .join('');

  return `
    <div style="background-color: #EFECE9; border-radius: 10px; padding: 12px 14px;">
      <div style="font-size: 12px; font-weight: 700; color: #1A1515; margin: 0 0 6px 0;">
        ${escapeHtml(section.title)}
      </div>
      <table role="presentation" style="width: 100%; border-collapse: collapse;">
        ${bullets}
      </table>
    </div>
  `;
}

/**
 * Generates an email-safe HTML invoice/receipt matching the official House of Avira bill.
 */
export function renderShippingBillEmailHtml(bill, { mode = 'invoice' } = {}) {
  const isReceipt = mode === 'receipt' || bill.paid;
  const currency = bill.currencySymbol || '₹';
  const fmt = (val) => formatBillCurrency(val, currency);

  const itemRowsHtml = bill.lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; color: #1A1515;">
          <div style="font-weight: 500;">${escapeHtml(item.name)}</div>
          ${
            item.variant
              ? `<div style="font-size: 11px; color: #6B6161; margin-top: 2px;">${escapeHtml(item.variant)}</div>`
              : ''
          }
        </td>
        <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; color: #1A1515; text-align: center; width: 48px;">
          ${item.qty}
        </td>
        <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; color: #1A1515; text-align: right; white-space: nowrap;">
          ${escapeHtml(fmt(item.unitPrice))}
        </td>
        <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; color: #1A1515; text-align: right; font-weight: 600; white-space: nowrap;">
          ${escapeHtml(fmt(item.total))}
        </td>
      </tr>`
    )
    .join('');

  const [secA, secB, secC, secD] = SHIPPING_BREAKDOWN_SECTIONS;

  const statusBadgeStyle = bill.paid
    ? 'color: #166534; font-weight: 700;'
    : 'color: #9A3412; font-weight: 700;';

  const actionBannerHtml = bill.paid
    ? `
      <table role="presentation" style="width: 100%; border-collapse: collapse; margin: 14px 0 6px 0; background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 10px;">
        <tr>
          <td style="padding: 14px 16px;">
            <div style="font-size: 12px; font-weight: 700; color: #166534; text-transform: uppercase; letter-spacing: 0.8px;">
              &#10003; Payment Confirmed &mdash; Dispatch Processing
            </div>
            <div style="font-size: 12.5px; color: #15803D; margin-top: 4px; line-height: 1.5;">
              Shipping &amp; import charges of <strong>${escapeHtml(fmt(bill.shippingAmount))}</strong> have been received${bill.razorpayPaymentId ? ` (Ref: <strong>${escapeHtml(bill.razorpayPaymentId)}</strong>)` : ''}. Your order is now moving forward for dispatch.
            </div>
          </td>
          ${
            bill.billUrl
              ? `
          <td style="padding: 14px 16px; text-align: right; vertical-align: middle; white-space: nowrap;">
            <a href="${escapeHtml(bill.billUrl)}" style="display: inline-block; background-color: #166534; color: #FFFFFF; text-decoration: none; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; padding: 10px 16px; border-radius: 999px;">
              View / Download Bill
            </a>
          </td>`
              : ''
          }
        </tr>
      </table>`
    : `
      <table role="presentation" style="width: 100%; border-collapse: collapse; margin: 14px 0 6px 0; background-color: #FDF8F8; border: 1px solid #E5CECE; border-radius: 10px;">
        <tr>
          <td style="padding: 14px 16px;">
            <div style="font-size: 12px; font-weight: 700; color: #5C1D24; text-transform: uppercase; letter-spacing: 0.8px;">
              Shipping &amp; Import Payment Due${bill.dueDate ? ` &bull; Due ${escapeHtml(bill.dueDate)}` : ''}
            </div>
            <div style="font-size: 12.5px; color: #4A3E3E; margin-top: 4px; line-height: 1.5;">
              Amount payable now to dispatch your order: <strong style="color: #1A1515; font-size: 14px;">${escapeHtml(fmt(bill.shippingAmount))}</strong>
              ${bill.productPaid ? ' (Product payment already completed)' : ''}
            </div>
          </td>
          <td style="padding: 14px 16px; text-align: right; vertical-align: middle; white-space: nowrap;">
            ${
              bill.paymentLinkUrl
                ? `<a href="${escapeHtml(bill.paymentLinkUrl)}" style="display: inline-block; background-color: #111111; color: #FFFFFF; text-decoration: none; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.4px; padding: 11px 22px; border-radius: 999px;">Pay Shipping Now</a>`
                : ''
            }
            ${
              bill.billUrl
                ? `<div style="margin-top: 6px;"><a href="${escapeHtml(bill.billUrl)}" style="font-size: 11px; color: #5C1D24; text-decoration: underline;">View Printable Bill</a></div>`
                : ''
            }
          </td>
        </tr>
      </table>`;

  const notesHtml = INVOICE_ORDER_NOTES.map(
    (note) => `
      <tr>
        <td style="width: 14px; vertical-align: top; padding: 2px 0; color: #1A1515; font-size: 11.5px;">&bull;</td>
        <td style="vertical-align: top; padding: 2px 0; color: #2D2626; font-size: 11.5px; line-height: 1.45;">${escapeHtml(note)}</td>
      </tr>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>House of Avira Invoice — ${escapeHtml(bill.invoiceNumber)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F4F1EE; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1A1515;">
  <table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #F4F1EE; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" style="width: 100%; max-width: 720px; border-collapse: collapse; background-color: #FAF9F7; border: 1px solid #E5DED8; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 28px 22px 28px;">

              <!-- Top Star Divider & Brand Title -->
              <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 10px;">
                <tr>
                  <td style="width: 46%; border-bottom: 1px solid #4A4444; height: 1px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td style="width: 8%; text-align: center; font-size: 18px; color: #1A1515; line-height: 1;">&#10022;</td>
                  <td style="width: 46%; border-bottom: 1px solid #4A4444; height: 1px; font-size: 0; line-height: 0;">&nbsp;</td>
                </tr>
              </table>

              <div style="text-align: center; margin-bottom: 14px;">
                <div style="font-size: 27px; font-weight: 600; letter-spacing: 3px; color: #111111; line-height: 1.15;">
                  HOUSE OF AVIRA
                </div>
                <div style="font-size: 13px; color: #4A4444; letter-spacing: 0.4px; margin-top: 3px;">
                  bringing your favourite finds closer.
                </div>
              </div>

              <!-- INVOICE Header & Metadata -->
              <div style="font-size: 22px; font-weight: 800; color: #111111; letter-spacing: 0.5px; margin: 4px 0 8px 0;">
                ${isReceipt ? 'TAX &amp; SHIPPING INVOICE (PAID)' : 'INVOICE'}
              </div>

              <table role="presentation" style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 10px;">
                <tr>
                  <td style="width: 135px; padding: 2.5px 0; color: #1A1515;">Invoice Number</td>
                  <td style="width: 14px; padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; font-weight: 600; color: #111111;">${escapeHtml(bill.invoiceNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 2.5px 0; color: #1A1515;">Invoice Date</td>
                  <td style="padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; color: #111111;">${escapeHtml(bill.invoiceDate)}</td>
                </tr>
                <tr>
                  <td style="padding: 2.5px 0; color: #1A1515;">Order ID</td>
                  <td style="padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; font-weight: 600; color: #111111;">${escapeHtml(bill.orderId)}</td>
                </tr>
                <tr>
                  <td style="padding: 2.5px 0; color: #1A1515;">Customer Name</td>
                  <td style="padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; font-weight: 500; color: #111111;">${escapeHtml(bill.customerName)}</td>
                </tr>
                <tr>
                  <td style="padding: 2.5px 0; color: #1A1515;">Payment Status</td>
                  <td style="padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; ${statusBadgeStyle}">${escapeHtml(bill.paymentStatusLabel)}</td>
                </tr>
                ${
                  bill.razorpayPaymentId
                    ? `<tr>
                  <td style="padding: 2.5px 0; color: #1A1515;">Payment Ref</td>
                  <td style="padding: 2.5px 0; color: #1A1515;">:</td>
                  <td style="padding: 2.5px 0; color: #111111; font-family: monospace; font-size: 12px;">${escapeHtml(bill.razorpayPaymentId)}</td>
                </tr>`
                    : ''
                }
              </table>

              <div style="border-top: 1px solid #4A4444; margin: 10px 0 4px 0;"></div>

              ${actionBannerHtml}

              ${
                bill.hasProductDetails
                  ? `
              <!-- 1. PRODUCT DETAILS -->
              ${renderSectionPillHtml('1. Product Details')}
              <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 6px;">
                <thead>
                  <tr style="background-color: #EFE5E5;">
                    <th style="padding: 8px 10px; border: 1px solid #C8BEBC; text-align: left; font-size: 12.5px; font-weight: 700; color: #1A1515;">Product Description</th>
                    <th style="padding: 8px 10px; border: 1px solid #C8BEBC; text-align: center; font-size: 12.5px; font-weight: 700; color: #1A1515; width: 48px;">Qty</th>
                    <th style="padding: 8px 10px; border: 1px solid #C8BEBC; text-align: right; font-size: 12.5px; font-weight: 700; color: #1A1515;">Unit Price</th>
                    <th style="padding: 8px 10px; border: 1px solid #C8BEBC; text-align: right; font-size: 12.5px; font-weight: 700; color: #1A1515;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemRowsHtml}
                </tbody>
              </table>
              <table role="presentation" style="width: 100%; border-collapse: collapse;">
                ${
                  bill.discountAmount > 0
                    ? `<tr>
                  <td style="text-align: right; font-size: 12.5px; color: #555555; padding: 2px 6px;">Items Subtotal:</td>
                  <td style="text-align: right; font-size: 12.5px; color: #1A1515; padding: 2px 6px; width: 110px;">${escapeHtml(fmt(bill.productSubtotal))}</td>
                </tr>
                <tr>
                  <td style="text-align: right; font-size: 12.5px; color: #166534; padding: 2px 6px;">Discount Applied:</td>
                  <td style="text-align: right; font-size: 12.5px; color: #166534; padding: 2px 6px; width: 110px;">-${escapeHtml(fmt(bill.discountAmount))}</td>
                </tr>`
                    : ''
                }
                <tr>
                  <td style="text-align: right; font-size: 13px; font-weight: 700; color: #1A1515; padding: 4px 6px;">Product Subtotal${bill.productPaid ? ' (Paid)' : ''}:</td>
                  <td style="text-align: right; font-size: 13px; font-weight: 700; color: #1A1515; padding: 4px 6px; width: 110px;">${escapeHtml(fmt(bill.netProductTotal))}</td>
                </tr>
              </table>`
                  : ''
              }

              <!-- 2. INTERNATIONAL SHIPPING, IMPORT & DELIVERY -->
              ${renderSectionPillHtml('2. International Shipping, Import & Delivery')}
              <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 6px;">
                <tr>
                  <td style="padding: 9px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; color: #1A1515;">
                    Consolidated International Shipping, Import &amp; Delivery Charges
                    ${bill.weightKg ? `<span style="color: #6B6161; font-size: 11px;"> &bull; Weight: ${bill.weightKg} kg</span>` : ''}
                  </td>
                  <td style="padding: 9px 10px; border: 1px solid #C8BEBC; font-size: 12.5px; font-weight: 600; color: #1A1515; text-align: right; width: 110px; white-space: nowrap;">
                    ${escapeHtml(fmt(bill.shippingAmount))}
                  </td>
                </tr>
              </table>
              <table role="presentation" style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="text-align: right; font-size: 13px; font-weight: 700; color: #1A1515; padding: 4px 6px;">
                    Shipping &amp; Import Subtotal (${bill.paid ? 'Paid' : 'Due Now'}):
                  </td>
                  <td style="text-align: right; font-size: 13px; font-weight: 700; color: #1A1515; padding: 4px 6px; width: 110px;">
                    ${escapeHtml(fmt(bill.shippingAmount))}
                  </td>
                </tr>
              </table>

              <!-- 3. SHIPPING COST BREAKDOWN -->
              ${renderSectionPillHtml('3. Shipping Cost Breakdown')}
              <p style="font-size: 12px; font-style: italic; color: #2D2626; line-height: 1.45; margin: 4px 0 10px 0;">
                ${escapeHtml(SHIPPING_BREAKDOWN_INTRO)}
              </p>

              <table role="presentation" style="width: 100%; border-collapse: separate; border-spacing: 8px 8px; margin: 0 -8px;">
                <tr>
                  <td style="width: 50%; vertical-align: top;">${renderBreakdownCardHtml(secA)}</td>
                  <td style="width: 50%; vertical-align: top;">${renderBreakdownCardHtml(secB)}</td>
                </tr>
                <tr>
                  <td style="width: 50%; vertical-align: top;">${renderBreakdownCardHtml(secC)}</td>
                  <td style="width: 50%; vertical-align: top;">${renderBreakdownCardHtml(secD)}</td>
                </tr>
              </table>

              <p style="font-size: 11px; font-style: italic; color: #3D3535; line-height: 1.45; margin: 8px 0 4px 0;">
                <strong>Note:</strong> ${escapeHtml(SHIPPING_BREAKDOWN_NOTE.replace(/^Note:\s*/i, ''))}
              </p>

              <!-- 4. FINAL INVOICE SUMMARY -->
              <table role="presentation" style="width: 100%; border-collapse: collapse; margin-top: 8px;">
                <tr>
                  <td style="width: 57%; vertical-align: top; padding-right: 12px;">
                    ${renderSectionPillHtml('4. Final Invoice Summary')}
                    <table role="presentation" style="width: 100%; border-collapse: collapse;">
                      <thead>
                        <tr style="background-color: #EFE5E5;">
                          <th style="padding: 7px 10px; border: 1px solid #C8BEBC; text-align: left; font-size: 12px; font-weight: 700; color: #1A1515;">Description</th>
                          <th style="padding: 7px 10px; border: 1px solid #C8BEBC; text-align: right; font-size: 12px; font-weight: 700; color: #1A1515;">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${
                          bill.hasProductDetails
                            ? `<tr>
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 12px;">Product Subtotal${bill.productPaid ? ' (Paid)' : ''}</td>
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 12px; text-align: right; white-space: nowrap;">${escapeHtml(fmt(bill.netProductTotal))}</td>
                        </tr>`
                            : ''
                        }
                        <tr>
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 12px;">International Shipping, Import &amp; Delivery</td>
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 12px; text-align: right; white-space: nowrap;">${escapeHtml(fmt(bill.shippingAmount))}</td>
                        </tr>
                        <tr style="background-color: #EFE5E5;">
                          <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12px; font-weight: 700; color: #111111;">
                            ${bill.paid ? 'TOTAL ORDER VALUE' : 'TOTAL AMOUNT PAYABLE'}
                          </td>
                          <td style="padding: 8px 10px; border: 1px solid #C8BEBC; font-size: 12px; font-weight: 700; text-align: right; color: #111111; white-space: nowrap;">
                            ${escapeHtml(fmt(bill.grandTotal))}
                          </td>
                        </tr>
                        ${
                          bill.productPaid && !bill.paid
                            ? `<tr style="background-color: #FFFBEB;">
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 11.5px; font-weight: 700; color: #92400E;">SHIPPING BALANCE DUE NOW</td>
                          <td style="padding: 7px 10px; border: 1px solid #C8BEBC; font-size: 12px; font-weight: 700; text-align: right; color: #92400E; white-space: nowrap;">${escapeHtml(fmt(bill.shippingPayableNow))}</td>
                        </tr>`
                            : ''
                        }
                      </tbody>
                    </table>
                  </td>
                  <td style="width: 43%; vertical-align: middle; padding-top: 28px;">
                    <div style="background-color: #EADADA; border-radius: 12px; padding: 18px 14px; text-align: center;">
                      <div style="font-size: 14px; font-weight: 700; color: #1A1515;">Grand Total:</div>
                      <div style="font-size: 30px; font-weight: 800; color: #111111; line-height: 1.2; margin: 4px 0 8px 0;">
                        ${escapeHtml(fmt(bill.grandTotal))}/-
                      </div>
                      <div style="font-size: 11px; font-weight: 700; color: #1A1515;">Amount in Words:</div>
                      <div style="font-size: 11px; color: #2D2626; line-height: 1.4; margin-top: 2px;">
                        ${escapeHtml(bill.grandTotalWords)}.
                      </div>
                      ${
                        bill.productPaid && !bill.paid
                          ? `<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #D3BDBD; font-size: 11px; color: #5C1D24; font-weight: 700;">
                              Payable on Shipping Link: ${escapeHtml(fmt(bill.shippingPayableNow))}/-
                            </div>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              </table>

              <!-- 5. ORDER & DELIVERY INFORMATION -->
              ${renderSectionPillHtml('5. Order & Delivery Information')}
              <table role="presentation" style="width: 100%; border-collapse: collapse; margin-bottom: 14px;">
                ${notesHtml}
              </table>

              <div style="border-top: 1px solid #4A4444; margin: 14px 0 12px 0;"></div>

              <div style="text-align: center; margin-bottom: 14px;">
                <div style="font-size: 12.5px; font-weight: 700; letter-spacing: 0.4px; color: #1A1515;">
                  THANK YOU FOR SHOPPING WITH HOUSE OF AVIRA!
                </div>
                <div style="font-size: 12px; font-style: italic; color: #4A4444; margin-top: 2px;">
                  We appreciate your trust and support.
                </div>
              </div>

              <table role="presentation" style="width: 100%; border-collapse: collapse; font-size: 12px; color: #1A1515;">
                <tr>
                  <td style="text-align: left;">
                    <a href="https://www.instagram.com/houseof_avira/" style="color: #1A1515; text-decoration: none; font-weight: 500;">
                      Instagram: @houseof_avira
                    </a>
                  </td>
                  <td style="text-align: right;">
                    <a href="https://houseofavira.shop" style="color: #1A1515; text-decoration: none; font-weight: 500;">
                      houseofavira.shop
                    </a>
                  </td>
                </tr>
              </table>

            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

