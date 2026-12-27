'use client';

import { useState } from 'react';
import {
  X,
  ShieldCheck,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { adminFetch } from '@/lib/auth-fetch';
import { formatCurrency } from '@/lib/shipping-constants';

export default function VerifyRazorpayModal({
  isOpen,
  invoice,
  onClose,
  onVerified,
}) {
  const [inputVal, setInputVal] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [recentLinks, setRecentLinks] = useState(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !invoice) return null;

  const resetAndClose = () => {
    setInputVal('');
    setRecentLinks(null);
    setLinkSearch('');
    setErrorMsg('');
    setSuccessMsg('');
    onClose();
  };

  const runVerify = async (overrideInput = null) => {
    const valueToVerify = overrideInput !== null ? overrideInput : inputVal.trim();
    setVerifying(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminFetch(`/api/shipping/invoices/${invoice.id}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpay_input: valueToVerify,
          send_email: sendEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || data.details || 'Verification failed');
        return;
      }
      setSuccessMsg(
        data.message || 'Verified against Razorpay and marked as PAID!'
      );
      if (onVerified) {
        await onVerified();
      }
      setTimeout(() => {
        resetAndClose();
      }, 900);
    } catch (err) {
      setErrorMsg(err.message || 'Network error during Razorpay verification');
    } finally {
      setVerifying(false);
    }
  };

  const loadRecentRazorpayLinks = async () => {
    setLoadingLinks(true);
    setErrorMsg('');
    try {
      const res = await adminFetch('/api/shipping/razorpay-links?paid_only=true');
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not load recent Razorpay links');
        return;
      }
      setRecentLinks(data.paymentLinks || []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed fetching Razorpay links');
    } finally {
      setLoadingLinks(false);
    }
  };

  const filteredLinks = Array.isArray(recentLinks)
    ? recentLinks.filter((l) => {
        if (!linkSearch.trim()) return true;
        const q = linkSearch.trim().toLowerCase();
        return (
          l.customer_name?.toLowerCase().includes(q) ||
          l.customer_email?.toLowerCase().includes(q) ||
          l.reference_id?.toLowerCase().includes(q) ||
          l.id?.toLowerCase().includes(q) ||
          l.short_url?.toLowerCase().includes(q) ||
          l.order_id?.toLowerCase().includes(q) ||
          String(l.amount_paid || l.amount).includes(q)
        );
      })
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-[#d2d2d7]/70 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#d2d2d7]/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0071e3]" />
            <div>
              <h3 className="text-sm font-bold text-black">
                Verify Payment with Razorpay
              </h3>
              <p className="text-[11px] text-[#86868b]">
                {invoice.invoice_number} &bull; Order #{invoice.order_id} &bull;{' '}
                {formatCurrency(invoice.amount_due, 'INR')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] flex items-center justify-center text-[#86868b] hover:text-black cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Customer summary */}
          <div className="bg-[#F5F5F7] rounded-xl p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-black">{invoice.customer_name}</p>
              <p className="text-[#86868b]">{invoice.customer_email}</p>
            </div>
            {invoice.payment_link_url && (
              <a
                href={invoice.payment_link_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0071e3] hover:underline"
              >
                {invoice.payment_link_url}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Quick Auto-check */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={verifying}
              onClick={() => runVerify('')}
              className="w-full py-2.5 px-4 rounded-xl bg-black text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-60 flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {verifying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Auto-Check Linked Razorpay Invoice Now
            </button>
            <p className="text-[11px] text-[#86868b]">
              Checks the attached link ID, invoice number ({invoice.invoice_number}), short link, and order ID directly against Razorpay.
            </p>
          </div>

          <hr className="border-[#e5e5ea]" />

          {/* Manual ID / URL verification */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-black">
              Or paste a Razorpay Payment ID, Link ID, or Short URL
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder="pay_... / plink_... / https://rzp.io/..."
                className="flex-1 px-3.5 py-2 border border-[#d2d2d7] rounded-xl text-xs text-black placeholder-[#86868b] focus:outline-none focus:ring-2 focus:ring-[#0071e3]"
              />
              <button
                type="button"
                disabled={verifying || !inputVal.trim()}
                onClick={() => runVerify(inputVal.trim())}
                className="px-4 py-2 rounded-xl bg-[#0071e3] text-white text-xs font-bold hover:bg-[#0077ed] disabled:opacity-50 cursor-pointer shrink-0"
              >
                Verify
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="rounded border-gray-300"
            />
            Send official Paid Bill &amp; Receipt email to customer once verified
          </label>

          <hr className="border-[#e5e5ea]" />

          {/* Browse recent paid Razorpay links */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-black">
                Recent Paid Links on Razorpay
              </span>
              <button
                type="button"
                disabled={loadingLinks}
                onClick={loadRecentRazorpayLinks}
                className="text-xs font-bold text-[#0071e3] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {loadingLinks
                  ? 'Loading...'
                  : recentLinks
                    ? 'Refresh List'
                    : 'Browse Paid Razorpay Links'}
              </button>
            </div>

            {Array.isArray(recentLinks) && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868b]" />
                  <input
                    type="text"
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    placeholder="Filter by customer name, email, ref, or amount..."
                    className="w-full pl-8 pr-3 py-2 bg-[#F5F5F7] rounded-lg text-xs text-black placeholder-[#86868b] focus:outline-none"
                  />
                </div>

                {filteredLinks.length === 0 ? (
                  <p className="text-xs text-[#86868b] py-3 text-center">
                    No matching paid Razorpay links found.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#e5e5ea] border border-[#d2d2d7]/60 rounded-xl">
                    {filteredLinks.map((l) => (
                      <div
                        key={l.id}
                        className="p-2.5 flex items-center justify-between gap-2 text-xs hover:bg-[#F5F5F7]"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-black truncate">
                            {l.customer_name || l.customer_email || l.reference_id || l.id}
                          </p>
                          <p className="text-[11px] text-[#86868b] truncate">
                            {l.reference_id ? `Ref: ${l.reference_id} • ` : ''}
                            {formatCurrency(l.amount_paid || l.amount, 'INR')} &bull;{' '}
                            <span className="font-mono">{l.id}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={verifying}
                          onClick={() => runVerify(l.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          Attach &amp; Verify
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
