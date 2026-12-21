// ─── Shipment Batch Management — Constants & Helpers ───
// Centralized enums, status labels, colors, and currency config

// ── Order Status ──
export const ORDER_STATUS = {
  PLACED: 'PLACED',
  PRODUCT_PAID: 'PRODUCT_PAID',
  WEIGHT_ENTERED: 'WEIGHT_ENTERED',
  IN_BATCH: 'IN_BATCH',
  SHIPPING_INVOICED: 'SHIPPING_INVOICED',
  SHIPPING_PAID: 'SHIPPING_PAID',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

export const ORDER_STATUS_LABELS = {
  [ORDER_STATUS.PLACED]: 'Order Placed',
  [ORDER_STATUS.PRODUCT_PAID]: 'Product Paid',
  [ORDER_STATUS.WEIGHT_ENTERED]: 'Weight Entered',
  [ORDER_STATUS.IN_BATCH]: 'In Batch',
  [ORDER_STATUS.SHIPPING_INVOICED]: 'Shipping Invoiced',
  [ORDER_STATUS.SHIPPING_PAID]: 'Shipping Paid',
  [ORDER_STATUS.PROCESSING]: 'Processing',
  [ORDER_STATUS.SHIPPED]: 'Shipped',
  [ORDER_STATUS.DELIVERED]: 'Delivered',
  [ORDER_STATUS.CANCELLED]: 'Cancelled',
};

// ── Weight Status ──
export const WEIGHT_STATUS = {
  PENDING: 'PENDING',
  ENTERED: 'ENTERED',
};

// ── Product Payment Status ──
export const PRODUCT_PAYMENT_STATUS = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  FAILED: 'FAILED',
};

// ── Shipping Payment Status ──
export const SHIPPING_PAYMENT_STATUS = {
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  NOT_PAID: 'NOT_PAID',
  PAID: 'PAID',
};

// ── Batch Status ──
export const BATCH_STATUS = {
  OPEN: 'OPEN',
  WAITING_FINAL_COST: 'WAITING_FINAL_COST',
  COST_ALLOCATED: 'COST_ALLOCATED',
  INVOICES_GENERATED: 'INVOICES_GENERATED',
  CLOSED: 'CLOSED',
};

export const BATCH_STATUS_LABELS = {
  [BATCH_STATUS.OPEN]: 'Open',
  [BATCH_STATUS.WAITING_FINAL_COST]: 'Waiting for Final Cost',
  [BATCH_STATUS.COST_ALLOCATED]: 'Cost Allocated',
  [BATCH_STATUS.INVOICES_GENERATED]: 'Invoices Generated',
  [BATCH_STATUS.CLOSED]: 'Closed',
};

// ── Invoice Status ──
export const INVOICE_STATUS = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
};

export const INVOICE_PAYMENT_STATUS = {
  NOT_PAID: 'NOT_PAID',
  PAID: 'PAID',
  MANUAL_CONFIRMED: 'MANUAL_CONFIRMED',
};

// ── Status Colors (Tailwind class strings matching existing admin style) ──
export const STATUS_COLORS = {
  // Order statuses
  [ORDER_STATUS.PLACED]: { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  [ORDER_STATUS.PRODUCT_PAID]: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  [ORDER_STATUS.WEIGHT_ENTERED]: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  [ORDER_STATUS.IN_BATCH]: { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' },
  [ORDER_STATUS.SHIPPING_INVOICED]: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  [ORDER_STATUS.SHIPPING_PAID]: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  [ORDER_STATUS.PROCESSING]: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  [ORDER_STATUS.SHIPPED]: { bg: 'bg-cyan-50', text: 'text-cyan-700', border: 'border-cyan-200' },
  [ORDER_STATUS.DELIVERED]: { bg: 'bg-green-50', text: 'text-green-800', border: 'border-green-300' },
  [ORDER_STATUS.CANCELLED]: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
  // Batch statuses
  [BATCH_STATUS.OPEN]: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  [BATCH_STATUS.WAITING_FINAL_COST]: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  [BATCH_STATUS.COST_ALLOCATED]: { bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200' },
  [BATCH_STATUS.INVOICES_GENERATED]: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  [BATCH_STATUS.CLOSED]: { bg: 'bg-gray-100', text: 'text-gray-600', border: 'border-gray-200' },
  // Invoice statuses
  [INVOICE_STATUS.DRAFT]: { bg: 'bg-gray-100', text: 'text-gray-600', border: 'border-gray-200' },
  [INVOICE_STATUS.SENT]: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  [INVOICE_STATUS.PAID]: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  [INVOICE_STATUS.OVERDUE]: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
  [INVOICE_STATUS.CANCELLED]: { bg: 'bg-gray-100', text: 'text-gray-500', border: 'border-gray-200' },
  // Payment statuses
  [INVOICE_PAYMENT_STATUS.NOT_PAID]: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  [INVOICE_PAYMENT_STATUS.PAID]: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  [INVOICE_PAYMENT_STATUS.MANUAL_CONFIRMED]: { bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' },
  [SHIPPING_PAYMENT_STATUS.NOT_PAID]: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  [SHIPPING_PAYMENT_STATUS.PAID]: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  [SHIPPING_PAYMENT_STATUS.NOT_APPLICABLE]: { bg: 'bg-gray-50', text: 'text-gray-500', border: 'border-gray-200' },
  [PRODUCT_PAYMENT_STATUS.PENDING]: { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  [PRODUCT_PAYMENT_STATUS.CONFIRMED]: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  [PRODUCT_PAYMENT_STATUS.FAILED]: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
};

export function getStatusColor(status) {
  return STATUS_COLORS[status] || { bg: 'bg-gray-100', text: 'text-gray-600', border: 'border-gray-200' };
}

// ── Currency Configuration ──
export const CURRENCIES = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee' },
};

export function getCurrencyForCountry() {
  return CURRENCIES.INR;
}

export function formatCurrency(amount) {
  const rounded = Math.round(amount * 100) / 100;
  return `${CURRENCIES.INR.symbol}${rounded.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ── Allocation Helpers ──
export function roundCurrency(amount) {
  return Math.round(amount * 100) / 100;
}

export function generateBatchName() {
  const now = new Date();
  const month = now.toLocaleString('en-US', { month: 'short' }).toUpperCase();
  const year = now.getFullYear();
  const rand = Math.floor(Math.random() * 900) + 100;
  return `BATCH-${year}-${month}-${rand}`;
}

export function generateInvoiceNumber() {
  const now = new Date();
  const ts = now.getTime().toString(36).toUpperCase();
  return `SHP-INV-${ts}`;
}

/**
 * Returns true if the order's product payment is confirmed.
 */
export function isOrderProductPaid(order) {
  return order?.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED;
}

/**
 * Returns true if a shipping invoice has been paid (either via Razorpay or manual admin confirmation).
 */
export function isInvoicePaid(invoice) {
  if (!invoice) return false;
  return (
    invoice.payment_status === INVOICE_PAYMENT_STATUS.PAID ||
    invoice.payment_status === INVOICE_PAYMENT_STATUS.MANUAL_CONFIRMED ||
    invoice.invoice_status === INVOICE_STATUS.PAID
  );
}

/**
 * Returns true if an ID follows the official HOA sequential order format (e.g. HOA001).
 */
export function isOfficialOrderId(id) {
  return /^HOA\d+$/i.test(String(id || '').trim());
}

/**
 * Normalizes an order ID or search string for robust matching.
 * Removes spaces, dashes, hashes, and leading zeros from the numeric part.
 * e.g., "#HOR-031" -> "hor31"
 * e.g., "hor 31" -> "hor31"
 * e.g., "HOA001" -> "hoa1"
 */
export function normalizeOrderId(id) {
  if (!id) return '';
  const cleaned = id.toString().replace(/[\s#-]/g, '').toLowerCase();
  return cleaned.replace(/([a-z]+)0+(\d+)/, '$1$2');
}

/**
 * Checks if search string robustly matches an orderId.
 * Supports prefixes, dashes, hashes, missing/present leading zeros, and numeric-only searches.
 */
export function isOrderIdMatch(orderId, searchStr) {
  if (!orderId || !searchStr) return false;
  const rawOrder = orderId.toString().replace(/[\s#-]/g, '').toLowerCase();
  const rawSearch = searchStr.toString().replace(/[\s#-]/g, '').toLowerCase();
  if (!rawSearch) return false;

  // Direct substring match catches "#HOA064", "HOA064", "064", "64", "HOA0", "HOA06"
  if (rawOrder.includes(rawSearch)) return true;

  // Zero-stripped match catches "hoa64" <-> "HOA064", "hoa 5" <-> "HOA005"
  const normOrder = normalizeOrderId(orderId);
  const normSearch = normalizeOrderId(searchStr);
  if (normSearch && normOrder.includes(normSearch)) return true;

  // Numeric-only search with leading zeros catches "005" -> "5" against "hoa5"
  if (/^\d+$/.test(rawSearch)) {
    const strippedDigits = rawSearch.replace(/^0+(?=\d)/, '');
    if (strippedDigits && normOrder.includes(strippedDigits)) return true;
  }

  return false;
}

/**
 * Unified order search matcher for Admin Orders and Shipping tabs.
 */
export function matchesOrderSearch(order, searchTerm, { onlyConfirmedIdForHoa = false } = {}) {
  const trimmed = (searchTerm || '').trim();
  if (!trimmed) return true;

  const cleanText = trimmed.replace(/^#+/, '').trim().toLowerCase();
  if (!cleanText) return true;

  const isPaid = isOrderProductPaid(order);
  const allowDocIdMatch = onlyConfirmedIdForHoa
    ? (isPaid || !isOfficialOrderId(order.id))
    : true;

  if (
    (allowDocIdMatch && isOrderIdMatch(order.id, trimmed)) ||
    (isPaid && isOrderIdMatch(order.temp_order_id, trimmed)) ||
    isOrderIdMatch(order.razorpay_order_id, trimmed) ||
    isOrderIdMatch(order.razorpay_payment_id, trimmed)
  ) {
    return true;
  }

  const digitsSearch = cleanText.replace(/\D/g, '');
  const phone = String(order.customer_phone || order.shipping_address?.phone || '');
  const phoneDigits = phone.replace(/\D/g, '');

  return Boolean(
    order.customer_name?.toLowerCase().includes(cleanText) ||
    order.customer_email?.toLowerCase().includes(cleanText) ||
    phone.toLowerCase().includes(cleanText) ||
    (digitsSearch.length >= 3 && phoneDigits.includes(digitsSearch)) ||
    order.customer_country?.toLowerCase().includes(cleanText) ||
    order.customer_instagram?.toLowerCase().includes(cleanText) ||
    order.instagram?.toLowerCase().includes(cleanText) ||
    order.shipping_address?.city?.toLowerCase().includes(cleanText) ||
    order.shipping_address?.pincode?.toString().toLowerCase().includes(cleanText) ||
    order.items?.some(item => (item.name || item.title || '').toLowerCase().includes(cleanText))
  );
}
