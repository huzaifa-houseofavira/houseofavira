'use client';

const PENDING_VERIFY_KEY = 'hoa_pending_payment_verify';

function savePendingVerify(payload) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      PENDING_VERIFY_KEY,
      JSON.stringify({ ...payload, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearPendingVerify() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(PENDING_VERIFY_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Checks Razorpay live via server for a pending DB order (used on UPI app switch / modal dismiss).
 */
export async function checkOrderPaymentStatus(dbOrderId) {
  if (!dbOrderId) return { confirmed: false, order_id: null };
  try {
    const res = await fetch('/api/orders/check-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ db_order_id: dbOrderId }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.confirmed) {
      clearPendingVerify();
      return {
        confirmed: true,
        order_id: data.db_order_id || data.order_id || dbOrderId,
      };
    }
  } catch {
    // Best-effort check
  }
  return { confirmed: false, order_id: null };
}

/**
 * Verifies a Razorpay checkout response with automatic retries and server fallback lookup,
 * preventing false "Payment Verification Failed" errors after mobile UPI switching.
 */
export async function verifyProductPaymentWithRetry(payload, { maxAttempts = 3 } = {}) {
  savePendingVerify(payload);

  let lastMessage = 'Payment verification failed.';
  const delays = [400, 1000];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch('/api/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        clearPendingVerify();
        return {
          success: true,
          order_id: data.db_order_id || data.order_id || payload.db_order_id,
        };
      }

      lastMessage = data.message || `Verification error (${res.status})`;
      // Don't keep retrying client 4xx signature/validation errors
      if (res.status >= 400 && res.status < 500) {
        break;
      }
    } catch (err) {
      lastMessage = err.message || 'Network connection interrupted during verification.';
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, delays[attempt - 1] || 1000));
    }
  }

  // Final server-to-server Razorpay check in case browser response was disrupted on mobile resume
  const fallback = await checkOrderPaymentStatus(payload.db_order_id);
  if (fallback.confirmed) {
    return {
      success: true,
      order_id: fallback.order_id,
    };
  }

  return {
    success: false,
    message: lastMessage,
  };
}

/**
 * Recovers any interrupted client verification stored in localStorage (< 24 hours old).
 */
export async function recoverPendingBrowserPayment() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PENDING_VERIFY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.db_order_id || Date.now() - (parsed.savedAt || 0) > 24 * 60 * 60 * 1000) {
      clearPendingVerify();
      return null;
    }

    if (parsed.razorpay_payment_id && parsed.razorpay_order_id && parsed.razorpay_signature) {
      const res = await verifyProductPaymentWithRetry(parsed, { maxAttempts: 2 });
      if (res.success) return res;
    }

    const fallback = await checkOrderPaymentStatus(parsed.db_order_id);
    if (fallback.confirmed) {
      return { success: true, order_id: fallback.order_id };
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}
