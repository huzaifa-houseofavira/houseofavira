/**
 * Client-side GA4 / Google Tag e-commerce event helpers.
 * Dispatches standard GA4 e-commerce events through the global `window.gtag`
 * initialized in `src/app/layout.js` (GTM-TBM5JB25 -> G-NFB8W3LP0R).
 */

function isAnalyticsAllowed() {
  if (typeof window === 'undefined') return false;
  // Avoid polluting storefront analytics when admin is browsing /admin
  if (window.location.pathname.startsWith('/admin')) return false;
  return true;
}

function sendGtagEvent(eventName, params) {
  if (!isAnalyticsAllowed()) return;
  try {
    window.dataLayer = window.dataLayer || [];
    const gtag =
      typeof window.gtag === 'function'
        ? window.gtag
        : function () {
            window.dataLayer.push(arguments);
          };
    window.gtag = gtag;
    gtag('event', eventName, params);
  } catch (err) {
    console.warn('Analytics event failed:', eventName, err);
  }
}

export function formatGaItem(product, overrides = {}) {
  const price = Number(overrides.price ?? product?.price) || 0;
  const quantity = Number(overrides.quantity ?? product?.quantity) || 1;
  return {
    item_id: String(overrides.id || product?.id || product?.slug || 'unknown'),
    item_name: String(overrides.name || product?.name || product?.title || 'Item'),
    item_category: overrides.category || product?.category || undefined,
    item_variant:
      [overrides.color || product?.color, overrides.size || product?.size]
        .filter(Boolean)
        .join(' / ') || undefined,
    price,
    quantity,
  };
}

export function trackViewItem(product) {
  if (!product?.id) return;
  const item = formatGaItem(product);
  sendGtagEvent('view_item', {
    currency: 'INR',
    value: item.price,
    items: [item],
  });
}

export function trackAddToCart(product) {
  if (!product?.id) return;
  const item = formatGaItem(product);
  sendGtagEvent('add_to_cart', {
    currency: 'INR',
    value: item.price * item.quantity,
    items: [item],
  });
}

export function trackAddToWishlist(product) {
  if (!product?.id) return;
  const item = formatGaItem(product);
  sendGtagEvent('add_to_wishlist', {
    currency: 'INR',
    value: item.price,
    items: [item],
  });
}

export function trackBeginCheckout(cartItems = [], value = 0, coupon = null) {
  if (!Array.isArray(cartItems) || cartItems.length === 0) return;
  const items = cartItems.map((item) => formatGaItem(item));
  const payload = {
    currency: 'INR',
    value: Number(value) || 0,
    items,
  };
  if (coupon) payload.coupon = coupon;
  sendGtagEvent('begin_checkout', payload);
}

export function trackPurchase({ transactionId, items = [], value = 0, coupon = null }) {
  if (!transactionId || typeof window === 'undefined') return;
  const storageKey = `ga_purchase_${transactionId}`;
  try {
    if (window.sessionStorage.getItem(storageKey)) return;
    window.sessionStorage.setItem(storageKey, '1');
  } catch {
    // Ignore sessionStorage access restrictions
  }

  const formattedItems = Array.isArray(items) ? items.map((item) => formatGaItem(item)) : [];
  const payload = {
    transaction_id: String(transactionId),
    currency: 'INR',
    value: Number(value) || 0,
    items: formattedItems,
  };
  if (coupon) payload.coupon = coupon;
  sendGtagEvent('purchase', payload);
}
