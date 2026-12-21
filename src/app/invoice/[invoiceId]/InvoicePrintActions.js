'use client';

import Link from 'next/link';
import { ArrowLeft, CreditCard, Printer, CheckCircle2, Clock } from 'lucide-react';

export default function InvoicePrintActions({
  invoiceNumber,
  paid,
  paymentLinkUrl,
}) {
  return (
    <div className="max-w-[820px] mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 px-1 print:hidden">
      <div className="flex items-center gap-3">
        <Link
          href="/account"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-xs font-medium text-gray-700 hover:text-black hover:border-gray-300 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Account &amp; Orders
        </Link>
        <span className="text-xs font-mono text-gray-500 hidden sm:inline">
          {invoiceNumber}
        </span>
        {paid ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Paid
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
            <Clock className="w-3.5 h-3.5" />
            Pending Payment
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        {!paid && paymentLinkUrl && (
          <a
            href={paymentLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#8A001A] text-white text-xs font-semibold tracking-wide hover:bg-[#6e0015] transition-colors shadow-sm"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Pay Shipping Now
          </a>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-black text-white text-xs font-semibold tracking-wide hover:bg-neutral-800 transition-colors shadow-sm cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          Download / Print PDF
        </button>
      </div>
    </div>
  );
}
