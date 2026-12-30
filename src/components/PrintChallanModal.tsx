import React from 'react';
import { Printer, X } from 'lucide-react';
import { InventoryTransaction } from '../types/erp';
import { tr } from '../i18n/translations';
import { formatQty, getCompanyMeta, getDhakaNow } from '../utils/units';
import { useERP } from '../context/ERPContext';

interface Props {
  challanNo: string;
  transactions: InventoryTransaction[];
  onClose: () => void;
}

export const PrintChallanModal: React.FC<Props> = ({ challanNo, transactions, onClose }) => {
  const { lang } = useERP();
  const first = transactions[0];
  if (!first) return null;
  const company = getCompanyMeta(first.companyId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-auto">
      <div className="print-container w-full max-w-4xl rounded-xl bg-white text-slate-900 border border-slate-300 shadow-2xl overflow-hidden">
        <div className="no-print flex items-center justify-between px-6 py-4 bg-[#0B1729] text-white">
          <h3 className="text-base font-bold">
            {tr(lang, 'মালামাল ইস্যু চালান (A4 প্রিন্ট প্রিভিউ)', 'Material Issue Challan (A4 Print Preview)')}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#0B1729] hover:bg-[#c59f2a] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              {tr(lang, 'প্রিন্ট / PDF সেভ', 'Print / Save PDF')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6">
          {/* Official Header */}
          <div
            className={`border-b-2 pb-4 flex flex-wrap items-start justify-between gap-4 ${
              company.id === 'seaquant' ? 'border-[#0C4A6E]' : 'border-[#064E3B]'
            }`}
          >
            <div>
              <h1 className="text-2xl font-bold text-[#0B1729] tracking-tight uppercase">
                {company.name}
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {company.code} · {lang === 'bn' ? company.taglineBn : company.taglineEn}
              </p>
              <p
                className={`mt-2 inline-block text-sm font-bold ${
                  company.id === 'seaquant' ? 'text-[#0C4A6E]' : 'text-[#064E3B]'
                }`}
              >
                {tr(lang, 'মালামাল ইস্যু চালান / MATERIAL ISSUE CHALLAN', 'MATERIAL ISSUE CHALLAN')}
              </p>
            </div>
            <div className="text-right text-xs space-y-1 font-mono tabular-nums">
              <div><strong>Company:</strong> {company.shortName} ({company.code})</div>
              <div><strong>Challan No:</strong> {challanNo}</div>
              <div><strong>Date:</strong> {first.date} {first.time || ''}</div>
              <div><strong>Store:</strong> {first.sourceLocationName || '—'}</div>
            </div>
          </div>

          {/* Recipient Details */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
            <div>
              <div className="text-slate-500">{tr(lang, 'গ্রহীতার নাম', 'Recipient')}</div>
              <div className="font-semibold text-slate-900 mt-0.5">{first.recipientName || '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">{tr(lang, 'মাদার ভেসেল', 'Mother Vessel')}</div>
              <div className="font-semibold text-slate-900 mt-0.5">{first.vesselName || '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">{tr(lang, 'ঘাট / লোকেশন', 'Ghat / Location')}</div>
              <div className="font-semibold text-slate-900 mt-0.5">{first.ghatName || first.departmentName || '—'}</div>
            </div>
            <div>
              <div className="text-slate-500">{tr(lang, 'সম্ভাব্য রিটার্ন তারিখ', 'Expected Return')}</div>
              <div className="font-semibold text-slate-900 mt-0.5">{first.expectedReturnDate || '—'}</div>
            </div>
          </div>

          {/* Line Items */}
          <table className="w-full text-sm border border-slate-300 border-collapse">
            <thead>
              <tr className="bg-slate-100 text-left text-xs text-slate-700">
                <th className="border border-slate-300 px-3 py-2 w-12 text-center">#</th>
                <th className="border border-slate-300 px-3 py-2">{tr(lang, 'আইটেম কোড', 'Item Code')}</th>
                <th className="border border-slate-300 px-3 py-2">{tr(lang, 'আইটেমের বিবরণ', 'Description')}</th>
                <th className="border border-slate-300 px-3 py-2 text-right">{tr(lang, 'পরিমাণ ও ইউনিট', 'Qty & Unit')}</th>
                <th className="border border-slate-300 px-3 py-2">{tr(lang, 'ফেরতযোগ্য?', 'Returnable')}</th>
                <th className="border border-slate-300 px-3 py-2">{tr(lang, 'উদ্দেশ্য', 'Purpose')}</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((t, idx) => (
                <tr key={t.id}>
                  <td className="border border-slate-300 px-3 py-2 text-center tabular-nums">{idx + 1}</td>
                  <td className="border border-slate-300 px-3 py-2 font-mono text-xs">{t.itemCode || '—'}</td>
                  <td className="border border-slate-300 px-3 py-2 font-medium">{t.itemName}</td>
                  <td className="border border-slate-300 px-3 py-2 text-right font-mono tabular-nums font-semibold">
                    {formatQty(t.qtyScaled, t.unit, 'en')}
                  </td>
                  <td className="border border-slate-300 px-3 py-2 text-xs">
                    {t.isReturnable ? tr(lang, 'হ্যাঁ (ফেরতযোগ্য)', 'Yes') : tr(lang, 'না (ব্যবহার্য)', 'No')}
                  </td>
                  <td className="border border-slate-300 px-3 py-2 text-xs">{t.purpose || t.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {first.notes && (
            <p className="text-xs text-slate-700">
              <strong>{tr(lang, 'মন্তব্য:', 'Notes:')}</strong> {first.notes}
            </p>
          )}

          {/* 4 Signature Blocks */}
          <div className="grid grid-cols-4 gap-6 pt-16 text-center text-xs">
            <div className="border-t border-slate-400 pt-2">
              <div className="font-semibold">Prepared By</div>
              <div className="text-slate-500 mt-0.5">{first.createdByName || '—'}</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div className="font-semibold">Checked By</div>
              <div className="text-slate-500 mt-0.5">{tr(lang, 'স্টোর অফিসার', 'Store Officer')}</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div className="font-semibold">Approved By</div>
              <div className="text-slate-500 mt-0.5">{tr(lang, 'কর্তৃপক্ষ', 'Authority')}</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div className="font-semibold">Received By</div>
              <div className="text-slate-500 mt-0.5">{first.recipientName || '—'}</div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 text-right pt-2">
            Generated: {getDhakaNow().display} · SMSI INVENTORY PRO
          </div>
        </div>
      </div>
    </div>
  );
};
