'use client';

import { useState } from 'react';
import {
  X,
  ShieldCheck,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { adminFetch } from '@/lib/auth-fetch';
import { formatCurrency } from '@/lib/shipping-constants';

export default function VerifyOrderPaymentModal({
  isOpen,
  order,
  onClose,
  onConfirmed,
}) {
  const [inputVal, setInputVal] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [unclaimedPayments, setUnclaimedPayments] = useState(null);
  const [filterText, setFilterText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !order) return null;

  const resetAndClose = () => {
    setInputVal('');
    setUnclaimedPayments(null);
    setFilterText('');
    setErrorMsg('');
    setSuccessMsg('');
    onClose();
  };

  const runVerify = async (overrideInput = null) => {
    const val = overrideInput !== null ? overrideInput : inputVal.trim();
    setVerifying(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminFetch(`/api/admin/orders/${order.id}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpay_input: val,
          send_email: sendEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || 'Verification failed');
        return;
      }
      setSuccessMsg(data.message || 'Order verified and confirmed!');
      if (onConfirmed) {
        await onConfirmed(data.order, order.id);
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

  const loadUnclaimedPayments = async () => {
    setLoadingPayments(true);
    setErrorMsg('');
    try {
      const res = await adminFetch(`/api/admin/orders/${order.id}/verify`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || 'Could not load captured Razorpay payments');
        return;
      }
      setUnclaimedPayments(data.payments || []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed loading Razorpay payments');
    } finally {
      setLoadingPayments(false);
    }
  };

  const filteredPayments = Array.isArray(unclaimedPayments)
    ? unclaimedPayments.filter((p) => {
        if (!filterText.trim()) return true;
        const q = filterText.trim().toLowerCase();
        return (
          p.email?.toLowerCase().includes(q) ||
          p.contact?.toLowerCase().includes(q) ||
          p.payment_id?.toLowerCase().includes(q) ||
          p.razorpay_order_id?.toLowerCase().includes(q) ||
          p.receipt?.toLowerCase().includes(q) ||
          String(p.amount).includes(q)
        );
      })
    : [];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={resetAndClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-[#d2d2d7]/70 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#d2d2d7]/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0071e3]" />
            <div>
              <h3 className="text-sm font-bold text-black">
                Verify Product Payment with Razorpay
              </h3>
              <p className="text-[11px] text-[#86868b]">
                {order.customer_name} &bull; {formatCurrency(order.payable_amount || 0, 'INR')}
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
          <div className="bg-[#F5F5F7] rounded-xl p-3.5 text-xs space-y-1">
            <p className="font-semibold text-black">{order.customer_email}</p>
            {order.customer_phone && <p className="text-[#86868b]">{order.customer_phone}</p>}
            {order.razorpay_order_id && (
              <p className="text-[11px] text-[#86868b] font-mono">
                Current DB Razorpay Order ID: {order.razorpay_order_id}
              </p>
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
              Auto-Check Razorpay Now
            </button>
            <p className="text-[11px] text-[#86868b]">
              Checks all linked Razorpay Order IDs, receipt numbers, and matching captured customer payments.
            </p>
          </div>

          <hr className="border-[#e5e5ea]" />

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-black">
              Or paste Razorpay Payment ID (`pay_...`) or Order ID (`order_...`)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder="pay_ThBAvmX9vcssoP or order_ThBAqHkiITSps1"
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
            Send confirmation email to customer &amp; admin once confirmed
          </label>

          <hr className="border-[#e5e5ea]" />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-black">
                Unclaimed Captured Razorpay Payments
              </span>
              <button
                type="button"
                disabled={loadingPayments}
                onClick={loadUnclaimedPayments}
                className="text-xs font-bold text-[#0071e3] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {loadingPayments
                  ? 'Loading...'
                  : unclaimedPayments
                    ? 'Refresh List'
                    : 'Browse Unclaimed Payments'}
              </button>
            </div>

            {Array.isArray(unclaimedPayments) && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868b]" />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="Filter by email, phone, pay_..., or amount..."
                    className="w-full pl-8 pr-3 py-2 bg-[#F5F5F7] rounded-lg text-xs text-black placeholder-[#86868b] focus:outline-none"
                  />
                </div>

                {filteredPayments.length === 0 ? (
                  <p className="text-xs text-[#86868b] py-3 text-center">
                    No unclaimed captured payments found.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-[#e5e5ea] border border-[#d2d2d7]/60 rounded-xl">
                    {filteredPayments.map((p) => (
                      <div
                        key={p.payment_id}
                        className={`p-2.5 flex items-center justify-between gap-2 text-xs ${
                          p.likely_match ? 'bg-emerald-50/70' : 'hover:bg-[#F5F5F7]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-semibold text-black truncate">
                              {p.email || p.contact || p.payment_id}
                            </p>
                            {p.likely_match && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold uppercase tracking-wider">
                                Likely Match
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#86868b] truncate">
                            {formatCurrency(p.amount, 'INR')} &bull;{' '}
                            {p.method ? p.method.toUpperCase() : 'Online'}
                            {p.receipt ? ` • Receipt: ${p.receipt}` : ''} &bull;{' '}
                            <span className="font-mono">{p.payment_id}</span>
                          </p>
                          <p className="text-[10px] text-[#86868b]">
                            {p.created_at ? new Date(p.created_at).toLocaleString() : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={verifying}
                          onClick={() => runVerify(p.payment_id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          Match &amp; Confirm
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
