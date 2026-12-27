'use client';

import { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  Loader2,
  Send,
  CheckCircle2,
  XCircle,
  PackageX,
  MessageCircle,
  RefreshCw,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import StatusBadge from '@/components/admin/shipping/StatusBadge';
import ConfirmModal from '@/components/admin/shipping/ConfirmModal';
import VerifyRazorpayModal from '@/components/admin/shipping/VerifyRazorpayModal';
import { formatCurrency, isInvoicePaid, isOrderIdMatch } from '@/lib/shipping-constants';
import { adminFetch } from '@/lib/auth-fetch';

async function loadInvoicesFromApi({ batchId, sync = false }) {
  const params = new URLSearchParams();
  if (batchId) params.set('batch_id', batchId);
  if (sync) params.set('sync', 'true');
  const qs = params.toString();
  const url = `/api/shipping/invoices${qs ? `?${qs}` : ''}`;

  const res = await adminFetch(url);
  if (!res.ok) throw new Error('Failed to fetch invoices');
  return res.json();
}

function InvoicesContent() {
  const searchParams = useSearchParams();
  const initialBatchId = searchParams.get('batch_id');

  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const [actionLoading, setActionLoading] = useState(false);
  const [bulkSendingProgress, setBulkSendingProgress] = useState(null);
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, type: null, data: null });
  const [verifyModalInvoice, setVerifyModalInvoice] = useState(null);

  const fetchInvoices = useCallback(
    async ({ sync = false } = {}) => {
      try {
        const data = await loadInvoicesFromApi({ batchId: initialBatchId, sync });
        setInvoices(data.invoices || []);

        if (sync && data.syncedCount > 0) {
          setSyncNotice(
            `Synced ${data.syncedCount} paid shipping invoice${data.syncedCount === 1 ? '' : 's'} from Razorpay.`
          );
        } else if (sync) {
          setSyncNotice('');
        }
      } catch (err) {
        console.error(err);
        if (!sync) {
          alert('Error fetching invoices');
        }
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [initialBatchId]
  );

  useEffect(() => {
    let cancelled = false;
    loadInvoicesFromApi({ batchId: initialBatchId, sync: false })
      .then((data) => {
        if (cancelled) return;
        setInvoices(data.invoices || []);
        setLoading(false);

        setSyncing(true);
        return loadInvoicesFromApi({ batchId: initialBatchId, sync: true })
          .then((syncData) => {
            if (cancelled || !syncData) return;
            setInvoices(syncData.invoices || []);
            if (syncData.syncedCount > 0) {
              setSyncNotice(
                `Synced ${syncData.syncedCount} paid shipping invoice${syncData.syncedCount === 1 ? '' : 's'} from Razorpay.`
              );
            }
          })
          .catch((syncErr) => {
            console.warn('Background invoice sync skipped:', syncErr.message);
          })
          .finally(() => {
            if (!cancelled) setSyncing(false);
          });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialBatchId]);

  const handleManualSync = async () => {
    setSyncing(true);
    await fetchInvoices({ sync: true });
  };

  const handleAction = async (invoiceId, action, extraData = {}) => {
    setActionLoading(true);
    try {
      const res = await adminFetch(`/api/shipping/invoices/${invoiceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraData }),
      });
      if (!res.ok) throw new Error(`Failed to ${action}`);
      await fetchInvoices({ sync: false });
    } catch (err) {
      console.error(err);
      alert(err.message);
    } finally {
      setActionLoading(false);
      setConfirmModal({ isOpen: false });
    }
  };

  const handleDeleteInvoice = async (invoiceId) => {
    setActionLoading(true);
    try {
      const res = await adminFetch(`/api/shipping/invoices/${invoiceId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete invoice');
      await fetchInvoices({ sync: false });
    } catch (err) {
      console.error(err);
      alert(err.message);
    } finally {
      setActionLoading(false);
      setConfirmModal({ isOpen: false });
    }
  };

  const handleSendEmail = async (invoiceId) => {
    setActionLoading(true);
    try {
      const res = await adminFetch(`/api/shipping/invoices/${invoiceId}/send`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send email');
      alert(data.message || 'Email sent successfully');
      await fetchInvoices({ sync: false });
    } catch (err) {
      console.error(err);
      alert(err.message);
    } finally {
      setActionLoading(false);
      setConfirmModal({ isOpen: false });
    }
  };

  const handleBulkSendDrafts = async () => {
    const draftInvoices = invoices.filter(
      (inv) =>
        inv.invoice_status === 'DRAFT' &&
        !isInvoicePaid(inv) &&
        inv.customer_email
    );
    if (draftInvoices.length === 0) return;

    setConfirmModal({ isOpen: false });
    setActionLoading(true);
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < draftInvoices.length; i++) {
      setBulkSendingProgress({ current: i + 1, total: draftInvoices.length });
      try {
        const res = await adminFetch(`/api/shipping/invoices/${draftInvoices[i].id}/send`, {
          method: 'POST',
        });
        if (res.ok) {
          sent++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
      if (i < draftInvoices.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    setBulkSendingProgress(null);
    setActionLoading(false);
    await fetchInvoices({ sync: false });
    setSyncNotice(
      failed > 0
        ? `Sent ${sent} official bill email${sent === 1 ? '' : 's'} (${failed} failed).`
        : `Sent all ${sent} official bill email${sent === 1 ? '' : 's'} successfully.`
    );
  };

  const tabCounts = useMemo(() => {
    let draft = 0;
    let unpaid = 0;
    let paid = 0;
    for (const inv of invoices) {
      if (isInvoicePaid(inv)) {
        paid++;
      } else if (inv.invoice_status !== 'CANCELLED') {
        unpaid++;
        if (inv.invoice_status === 'DRAFT') {
          draft++;
        }
      }
    }
    return { ALL: invoices.length, DRAFT: draft, UNPAID: unpaid, PAID: paid };
  }, [invoices]);

  const filteredInvoices = invoices.filter((inv) => {
    const paid = isInvoicePaid(inv);

    // Status filter
    if (filterStatus !== 'ALL') {
      if (filterStatus === 'UNPAID' && (paid || inv.invoice_status === 'CANCELLED')) return false;
      if (filterStatus === 'PAID' && !paid) return false;
      if (filterStatus === 'DRAFT' && (inv.invoice_status !== 'DRAFT' || paid)) return false;
    }

    // Search filter
    const trimmed = search.trim();
    if (!trimmed) return true;
    const s = trimmed.replace(/#/g, '').trim().toLowerCase();
    if (!s) return true;
    return (
      inv.invoice_number?.toLowerCase().includes(s) ||
      isOrderIdMatch(inv.order_id, trimmed) ||
      inv.customer_name?.toLowerCase().includes(s) ||
      inv.customer_email?.toLowerCase().includes(s)
    );
  });

  if (loading) {
    return (
      <div
        className="flex flex-col items-center justify-center py-32"
        style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
      >
        <Loader2 className="w-8 h-8 animate-spin text-[#0071e3] mb-4" />
        <p className="text-sm font-medium text-[#86868b]">Loading &amp; syncing shipping invoices...</p>
      </div>
    );
  }

  const formatWhatsAppNumber = (phone) => {
    if (!phone) return '';
    const cleaned = phone.replace(/[^0-9]/g, '');
    if (cleaned.startsWith('9191') && cleaned.length === 14) {
      return cleaned.substring(2);
    }
    if (cleaned.startsWith('910') && cleaned.length === 13) {
      return '91' + cleaned.substring(3);
    }
    if (cleaned.length === 10) {
      return '91' + cleaned;
    }
    return cleaned;
  };

  return (
    <div
      className="space-y-6"
      style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
    >
      {initialBatchId && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between">
          <p className="text-sm text-blue-800">
            Filtering invoices for batch: <strong className="font-bold">{initialBatchId}</strong>
          </p>
          <Link
            href="/admin/shipping/invoices"
            className="text-xs text-blue-600 font-bold uppercase tracking-widest hover:underline"
          >
            Clear Filter
          </Link>
        </div>
      )}

      {syncNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between text-xs font-medium text-emerald-800">
          <span>{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice('')}
            className="text-emerald-700 hover:underline font-bold uppercase tracking-wider ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#86868b]" />
          <input
            type="text"
            placeholder="Search invoice, order, customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-[#d2d2d7] rounded-xl text-sm text-black placeholder-[#86868b] focus:outline-none focus:ring-2 focus:ring-[#0071e3] focus:border-transparent"
          />
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto flex-wrap">
          {tabCounts.DRAFT > 0 && (
            <button
              type="button"
              onClick={() => setConfirmModal({ type: 'SEND_ALL_DRAFTS', isOpen: true })}
              disabled={actionLoading || Boolean(bulkSendingProgress)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#0071e3] text-white rounded-lg text-[10px] font-bold uppercase tracking-widest hover:bg-[#0077ed] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {bulkSendingProgress ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Sending {bulkSendingProgress.current}/{bulkSendingProgress.total}...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  Send All Draft Bills ({tabCounts.DRAFT})
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-[#d2d2d7] rounded-lg text-[10px] font-bold uppercase tracking-widest text-black hover:bg-[#F5F5F7] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-[#0071e3]' : ''}`} />
            {syncing ? 'Syncing...' : 'Sync Razorpay'}
          </button>

          <div className="flex bg-[#e5e5ea] p-1 rounded-lg shrink-0 overflow-x-auto">
            {['ALL', 'DRAFT', 'UNPAID', 'PAID'].map((tab) => (
              <button
                key={tab}
                onClick={() => setFilterStatus(tab)}
                className={`px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-widest rounded-md whitespace-nowrap transition-all cursor-pointer ${
                  filterStatus === tab
                    ? 'bg-white text-black shadow-sm'
                    : 'text-[#86868b] hover:text-black'
                }`}
              >
                {tab} ({tabCounts[tab]})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      {filteredInvoices.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 bg-white rounded-2xl border border-[#d2d2d7]/50 shadow-sm">
          <PackageX className="w-12 h-12 text-[#d2d2d7] mb-4" />
          <h3 className="text-lg font-semibold text-black mb-1">No Invoices Found</h3>
          <p className="text-sm text-[#86868b]">
            {invoices.length === 0
              ? 'Invoices will appear here once generated from a shipment batch.'
              : 'No invoices match your current filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] overflow-hidden border border-[#d2d2d7]/50">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1000px]">
              <thead>
                <tr className="border-b border-[#d2d2d7]/50 text-[10px] font-bold uppercase tracking-widest text-[#86868b] bg-[#F5F5F7]/60">
                  <th className="px-5 py-4">Invoice #</th>
                  <th className="px-5 py-4">Customer</th>
                  <th className="px-5 py-4">Batch</th>
                  <th className="px-5 py-4">Linked Order</th>
                  <th className="px-5 py-4">Amount</th>
                  <th className="px-5 py-4">Invoice Status</th>
                  <th className="px-5 py-4">Payment</th>
                  <th className="px-5 py-4">Sent / Paid At</th>
                  <th className="px-5 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d2d2d7]/30">
                {filteredInvoices.map((inv) => {
                  const paid = isInvoicePaid(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-[#F5F5F7]/50 transition-colors">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className="text-xs font-bold text-black">{inv.invoice_number}</span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-col">
                          <span className="text-sm font-semibold text-black">{inv.customer_name}</span>
                          <span className="text-[11px] text-[#86868b]">{inv.customer_email}</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="text-xs font-bold text-[#86868b] flex items-center gap-1.5">
                          <Link
                            href={`/admin/shipping/batches/${inv.batch_id}`}
                            className="hover:text-[#0071e3] transition-colors"
                            title="View Batch"
                          >
                            {inv.batch_name || inv.batch_id?.substring(0, 8)}
                          </Link>
                        </div>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#86868b]">
                        #{inv.order_id}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className="text-sm font-bold text-black">
                          {formatCurrency(
                            paid && Number(inv.amount_paid) > 0 ? inv.amount_paid : inv.amount_due,
                            'INR'
                          )}
                        </span>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <StatusBadge status={paid ? 'PAID' : inv.invoice_status} />
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <StatusBadge status={inv.payment_status} />
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-xs text-[#86868b]">
                        {paid && inv.paid_at ? (
                          <span className="text-green-700 font-medium">
                            Paid {new Date(inv.paid_at).toLocaleDateString()}
                          </span>
                        ) : inv.sent_at ? (
                          `Sent ${new Date(inv.sent_at).toLocaleDateString()}`
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            href={`/invoice/${inv.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-neutral-200 hover:text-black transition-colors"
                            title="View / Download Official Bill"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </Link>

                          {inv.invoice_status !== 'CANCELLED' && (
                            <>
                              <button
                                onClick={() =>
                                  setConfirmModal({ type: 'SEND_EMAIL', isOpen: true, data: inv })
                                }
                                className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-blue-50 hover:text-blue-600 transition-colors cursor-pointer"
                                title={
                                  paid
                                    ? 'Email Official Paid Bill Receipt'
                                    : inv.invoice_status === 'DRAFT'
                                      ? 'Send Official Bill Email'
                                      : 'Resend Official Bill Email'
                                }
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                              <a
                                href={`https://wa.me/${formatWhatsAppNumber(inv.customer_phone)}?text=${encodeURIComponent(
                                  paid
                                    ? `Hello ${inv.customer_name || ''},\n\nThank you for your payment! Here is your official House of Avira Paid Bill (${inv.invoice_number}) for Order #${inv.order_id}:\nhttps://houseofavira.shop/invoice/${inv.id}\n\nYour order is moving forward for dispatch.`
                                    : `Hello ${inv.customer_name || ''},\n\nHere is your House of Avira shipping & import invoice ${inv.invoice_number} for Order #${inv.order_id}.\n\nAmount Due: ${formatCurrency(inv.amount_due, 'INR')}\n${inv.payment_link_url ? `Pay Here: ${inv.payment_link_url}\n` : ''}View / Download Official Bill: https://houseofavira.shop/invoice/${inv.id}\n\nLet us know if you need any help!`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-green-50 hover:text-green-600 transition-colors"
                                title={paid ? 'Share Paid Bill via WhatsApp' : 'Send Bill & Link via WhatsApp'}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            </>
                          )}

                          {!paid && inv.invoice_status !== 'CANCELLED' && (
                            <>
                              <button
                                onClick={() => setVerifyModalInvoice(inv)}
                                className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-indigo-50 hover:text-indigo-600 transition-colors cursor-pointer"
                                title="Verify with Razorpay"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  setConfirmModal({ type: 'MARK_PAID', isOpen: true, data: inv })
                                }
                                className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-green-50 hover:text-green-600 transition-colors cursor-pointer"
                                title="Mark as Paid"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  setConfirmModal({ type: 'CANCEL', isOpen: true, data: inv })
                                }
                                className="w-8 h-8 rounded-full bg-[#F5F5F7] text-[#86868b] flex items-center justify-center hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                                title="Delete Invoice"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {paid && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-green-600 bg-green-50 px-2 py-1 rounded ml-1">
                              <CheckCircle2 className="w-3 h-3" />{' '}
                              {inv.payment_status === 'MANUAL_CONFIRMED' ? 'Paid (Manual)' : 'Paid'}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirm Modals */}
      <ConfirmModal
        isOpen={confirmModal.isOpen && confirmModal.type === 'SEND_EMAIL'}
        onClose={() => setConfirmModal({ isOpen: false })}
        onConfirm={() => handleSendEmail(confirmModal.data?.id)}
        title={
          isInvoicePaid(confirmModal.data)
            ? 'Send Official Paid Bill Receipt'
            : 'Send Official Bill & Invoice Email'
        }
        message={
          isInvoicePaid(confirmModal.data)
            ? `This will email the official itemized House of Avira Paid Bill & Receipt for ${confirmModal.data?.invoice_number} to ${confirmModal.data?.customer_email}.`
            : `This will email the official itemized House of Avira Bill (including full cost breakdown and Pay Now link for ${formatCurrency(confirmModal.data?.amount_due)}) to ${confirmModal.data?.customer_email}.`
        }
        confirmText="Send Official Bill"
        loading={actionLoading}
      />

      <VerifyRazorpayModal
        isOpen={Boolean(verifyModalInvoice)}
        invoice={verifyModalInvoice}
        onClose={() => setVerifyModalInvoice(null)}
        onVerified={() => fetchInvoices({ sync: false })}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen && confirmModal.type === 'MARK_PAID'}
        onClose={() => setConfirmModal({ isOpen: false })}
        onConfirm={() => handleAction(confirmModal.data?.id, 'mark_paid')}
        title="Confirm Payment"
        message={`Are you sure you want to mark invoice ${confirmModal.data?.invoice_number} as PAID? This will also update the linked order to SHIPPING_PAID and send a payment confirmation email.`}
        confirmText="Confirm Payment"
        loading={actionLoading}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen && confirmModal.type === 'SEND_ALL_DRAFTS'}
        onClose={() => setConfirmModal({ isOpen: false })}
        onConfirm={handleBulkSendDrafts}
        title="Send All Draft Official Bills"
        message={`This will email the official House of Avira itemized shipping bill and payment link to all ${tabCounts.DRAFT} DRAFT invoice customer(s). Proceed?`}
        confirmText={`Send ${tabCounts.DRAFT} Bill Emails`}
        loading={actionLoading}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen && confirmModal.type === 'CANCEL'}
        onClose={() => setConfirmModal({ isOpen: false })}
        onConfirm={() => handleDeleteInvoice(confirmModal.data?.id)}
        title="Delete Invoice"
        message={`Are you sure you want to delete this invoice? The invoice will be permanently removed, and the linked order will be reset back to the batch ready state.`}
        confirmText="Delete Invoice"
        confirmVariant="destructive"
        loading={actionLoading}
      />
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <Suspense
      fallback={
        <div
          className="flex flex-col items-center justify-center py-32"
          style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
        >
          <Loader2 className="w-8 h-8 animate-spin text-[#0071e3] mb-4" />
          <p className="text-sm font-medium text-[#86868b]">Loading shipping invoices...</p>
        </div>
      }
    >
      <InvoicesContent />
    </Suspense>
  );
}
