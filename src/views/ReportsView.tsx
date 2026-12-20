import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, Share2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { COMPANY_INFO, tr } from '../i18n/translations';
import { TxStatus, TxType } from '../types/erp';
import { getDhakaNow, unscaleMoney, unscaleQty } from '../utils/units';
import {
  buildWhatsAppSummary,
  exportRowsToCSV,
  exportRowsToXLSX,
} from '../services/exportService';
import { logAudit } from '../services/inventoryEngine';

type ReportKind =
  | 'daily_stock'
  | 'monthly'
  | 'yearly'
  | 'purchase'
  | 'distribution'
  | 'return'
  | 'opening_closing'
  | 'supplier'
  | 'vessel'
  | 'ghat'
  | 'employee_outstanding'
  | 'damage_lost'
  | 'verification'
  | 'user_activity'
  | 'pending_approval';

const REPORT_LIST: Array<{ id: ReportKind; bn: string; en: string }> = [
  { id: 'daily_stock', bn: 'দৈনিক স্টক রিপোর্ট', en: 'Daily Stock Report' },
  { id: 'monthly', bn: 'মাসিক ইনভেন্টরি রিপোর্ট', en: 'Monthly Inventory Report' },
  { id: 'yearly', bn: 'বার্ষিক ইনভেন্টরি রিপোর্ট', en: 'Yearly Inventory Report' },
  { id: 'purchase', bn: 'ক্রয় রিপোর্ট', en: 'Purchase Report' },
  { id: 'distribution', bn: 'বিতরণ / ইস্যু রিপোর্ট', en: 'Distribution Report' },
  { id: 'return', bn: 'মালামাল রিটার্ন রিপোর্ট', en: 'Material Return Report' },
  { id: 'opening_closing', bn: 'ওপেনিং ও ক্লোজিং স্টক', en: 'Opening & Closing Stock' },
  { id: 'supplier', bn: 'সাপ্লায়ার-ভিত্তিক ক্রয়', en: 'Supplier-wise Purchase' },
  { id: 'vessel', bn: 'ভেসেল-ভিত্তিক ইনভেন্টরি', en: 'Vessel-wise Inventory' },
  { id: 'ghat', bn: 'ঘাট-ভিত্তিক ইনভেন্টরি', en: 'Ghat-wise Inventory' },
  { id: 'employee_outstanding', bn: 'কর্মচারী-ভিত্তিক বকেয়া রিটার্ন', en: 'Employee Outstanding' },
  { id: 'damage_lost', bn: 'ক্ষতিগ্রস্ত ও হারানো রিপোর্ট', en: 'Damage & Lost Report' },
  { id: 'verification', bn: 'ফিজিক্যাল ভেরিফিকেশন রিপোর্ট', en: 'Physical Verification Report' },
  { id: 'user_activity', bn: 'ব্যবহারকারী কার্যক্রম রিপোর্ট', en: 'User Activity Report' },
  { id: 'pending_approval', bn: 'অনুমোদন অপেক্ষমাণ রিপোর্ট', en: 'Pending Approval Report' },
];

export const ReportsView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, stockBalances, transactions, verifications, correctionRequests, auditLogs, showToast } = useERP();

  const [kind, setKind] = useState<ReportKind>('daily_stock');
  const [dateFrom, setDateFrom] = useState(getDhakaNow().date.slice(0, 7) + '-01');
  const [dateTo, setDateTo] = useState(getDhakaNow().date);

  const reportDef = REPORT_LIST.find((r) => r.id === kind)!;

  const { columns, rows } = useMemo((): {
    columns: string[];
    rows: Array<Record<string, string | number>>;
  } => {
    const inRange = (d: string) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);

    if (kind === 'daily_stock' || kind === 'opening_closing') {
      return {
        columns: ['Item', 'Location', 'Unit', 'Opening', 'Purchase', 'Issue', 'Return', 'Damage/Lost', 'Usable', 'Outstanding'],
        rows: stockBalances.map((b) => ({
          Item: b.itemName,
          Location: b.locationName,
          Unit: b.unit,
          Opening: unscaleQty(b.openingScaled),
          Purchase: unscaleQty(b.purchasedScaled),
          Issue: unscaleQty(b.issuedScaled),
          Return: unscaleQty(b.returnedGoodScaled),
          'Damage/Lost': unscaleQty((b.damagedScaled || 0) + (b.lostScaled || 0)),
          Usable: unscaleQty(b.usableScaled),
          Outstanding: unscaleQty(b.outstandingReturnableScaled),
        })),
      };
    }
    if (kind === 'purchase' || kind === 'supplier') {
      const list = transactions.filter((t) => t.type === TxType.PURCHASE && t.status !== TxStatus.REVERSED && inRange(t.date));
      return {
        columns: ['Date', 'TxNo', 'Supplier', 'Item', 'Qty', 'Unit', 'Rate_BDT', 'Total_BDT', 'Payment'],
        rows: list.map((t) => ({
          Date: t.date,
          TxNo: t.txNumber,
          Supplier: t.supplierName || '—',
          Item: t.itemName,
          Qty: unscaleQty(t.qtyScaled),
          Unit: t.unit,
          Rate_BDT: unscaleMoney(t.unitPriceScaled),
          Total_BDT: unscaleMoney(t.totalAmountScaled),
          Payment: t.paymentStatus || 'paid',
        })),
      };
    }
    if (kind === 'distribution' || kind === 'vessel' || kind === 'ghat') {
      const list = transactions.filter((t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && inRange(t.date));
      return {
        columns: ['Date', 'Challan', 'Vessel', 'Ghat', 'Recipient', 'Item', 'Qty', 'Unit'],
        rows: list.map((t) => ({
          Date: t.date,
          Challan: t.challanNo || t.txNumber,
          Vessel: t.vesselName || '—',
          Ghat: t.ghatName || '—',
          Recipient: t.recipientName || '—',
          Item: t.itemName,
          Qty: unscaleQty(t.qtyScaled),
          Unit: t.unit,
        })),
      };
    }
    if (kind === 'return') {
      const list = transactions.filter((t) => t.type === TxType.RETURN && inRange(t.date));
      return {
        columns: ['Date', 'ReturnNo', 'RefChallan', 'Item', 'Qty', 'Unit', 'Condition', 'ReturnedBy'],
        rows: list.map((t) => ({
          Date: t.date,
          ReturnNo: t.txNumber,
          RefChallan: t.challanNo || '—',
          Item: t.itemName,
          Qty: unscaleQty(t.qtyScaled),
          Unit: t.unit,
          Condition: t.condition || 'good',
          ReturnedBy: t.recipientName || '—',
        })),
      };
    }
    if (kind === 'employee_outstanding') {
      const list = transactions.filter(
        (t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && (t.returnedQtyScaled || 0) < t.qtyScaled
      );
      return {
        columns: ['Date', 'Challan', 'Recipient', 'Vessel', 'Item', 'Issued', 'Returned', 'Remaining', 'Unit', 'DueDate'],
        rows: list.map((t) => ({
          Date: t.date,
          Challan: t.challanNo || t.txNumber,
          Recipient: t.recipientName || '—',
          Vessel: t.vesselName || '—',
          Item: t.itemName,
          Issued: unscaleQty(t.qtyScaled),
          Returned: unscaleQty(t.returnedQtyScaled),
          Remaining: unscaleQty(t.qtyScaled - (t.returnedQtyScaled || 0)),
          Unit: t.unit,
          DueDate: t.expectedReturnDate || '—',
        })),
      };
    }
    if (kind === 'damage_lost') {
      const list = transactions.filter(
        (t) =>
          [TxType.DAMAGE, TxType.LOST, TxType.UNUSABLE, TxType.CONSUMED, TxType.WRITE_OFF].includes(t.type) &&
          inRange(t.date)
      );
      return {
        columns: ['Date', 'Type', 'Item', 'Qty', 'Unit', 'Location', 'Reason', 'Responsible'],
        rows: list.map((t) => ({
          Date: t.date,
          Type: t.type,
          Item: t.itemName,
          Qty: unscaleQty(t.qtyScaled),
          Unit: t.unit,
          Location: t.sourceLocationName || '—',
          Reason: t.purpose || '—',
          Responsible: t.recipientName || '—',
        })),
      };
    }
    if (kind === 'verification') {
      return {
        columns: ['Date', 'Item', 'Location', 'System', 'Physical', 'Diff', 'Unit', 'Status', 'VerifiedBy'],
        rows: verifications.map((v) => ({
          Date: v.date,
          Item: v.itemName,
          Location: v.locationName,
          System: unscaleQty(v.systemQtyScaled),
          Physical: unscaleQty(v.physicalQtyScaled),
          Diff: unscaleQty(v.diffQtyScaled),
          Unit: v.unit,
          Status: v.status,
          VerifiedBy: v.verifiedByName || '—',
        })),
      };
    }
    if (kind === 'user_activity') {
      return {
        columns: ['User', 'Role', 'Action', 'Entity', 'Summary'],
        rows: auditLogs.map((a) => ({
          User: a.userName,
          Role: a.userRole,
          Action: a.action,
          Entity: a.entityType,
          Summary: a.summary,
        })),
      };
    }
    if (kind === 'pending_approval') {
      return {
        columns: ['Type', 'Reference', 'Reason', 'RequestedBy', 'Status'],
        rows: [
          ...verifications.filter((v) => v.status === 'pending').map((v) => ({
            Type: 'Verification',
            Reference: v.itemName,
            Reason: v.reason || 'Stock mismatch',
            RequestedBy: v.verifiedByName || '—',
            Status: 'pending',
          })),
          ...correctionRequests.filter((c) => c.status === 'pending').map((c) => ({
            Type: 'Correction',
            Reference: c.txNumber,
            Reason: c.reason,
            RequestedBy: c.requestedByName || '—',
            Status: 'pending',
          })),
        ],
      };
    }
    // monthly / yearly general movement
    const list = transactions.filter((t) => inRange(t.date));
    return {
      columns: ['Date', 'TxNo', 'Type', 'Item', 'Qty', 'Unit', 'Amount_BDT', 'VesselOrSupplier', 'Status'],
      rows: list.map((t) => ({
        Date: t.date,
        TxNo: t.txNumber,
        Type: t.type,
        Item: t.itemName,
        Qty: unscaleQty(t.qtyScaled),
        Unit: t.unit,
        Amount_BDT: unscaleMoney(t.totalAmountScaled),
        VesselOrSupplier: t.vesselName || t.supplierName || t.recipientName || '—',
        Status: t.status,
      })),
    };
  }, [kind, dateFrom, dateTo, stockBalances, transactions, verifications, correctionRequests, auditLogs]);

  const handleXLSX = () => {
    exportRowsToXLSX(reportDef.en, rows, `SMSI_${kind}_${getDhakaNow().date}.xlsx`);
    if (profile) {
      void logAudit({
        user: profile,
        action: 'REPORT_EXPORTED_XLSX',
        entityType: 'report',
        summary: `Excel রিপোর্ট এক্সপোর্ট: ${reportDef.bn} (${rows.length} সারি)`,
      });
    }
    showToast('success', tr(lang, 'Excel (.xlsx) ফাইল ডাউনলোড হয়েছে।', 'Excel (.xlsx) exported.'));
  };

  const handleCSV = () => {
    exportRowsToCSV(rows, `SMSI_${kind}_${getDhakaNow().date}.csv`);
    showToast('success', tr(lang, 'CSV ফাইল ডাউনলোড হয়েছে।', 'CSV exported.'));
  };

  const handleWhatsAppCopy = async () => {
    const text = buildWhatsAppSummary({
      title: reportDef.bn,
      dateRange: `${dateFrom} → ${dateTo}`,
      highlights: [
        `মোট রেকর্ড: ${rows.length} টি`,
        ...rows.slice(0, 5).map((r) =>
          columns.slice(0, 4).map((c) => `${c}: ${r[c]}`).join(' | ')
        ),
      ],
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast('success', tr(lang, 'WhatsApp সারাংশ কপি হয়েছে! এখন পেস্ট করে পাঠান।', 'WhatsApp summary copied!'));
    } catch {
      showToast('info', tr(lang, 'ক্লিপবোর্ড অনুমতি নেই।', 'Clipboard permission unavailable.'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
          <label className="block text-xs font-bold mb-2">{tr(lang, 'রিপোর্ট নির্বাচন করুন (১৫টি)', 'Select Report (15)')}</label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ReportKind)}
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2.5 text-sm"
          >
            {REPORT_LIST.map((r) => (
              <option key={r.id} value={r.id}>{lang === 'bn' ? r.bn : r.en}</option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 flex items-end gap-2">
          <div className="flex-1">
            <label className="block text-xs mb-1">{tr(lang, 'হতে', 'From')}</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-2 text-xs" />
          </div>
          <div className="flex-1">
            <label className="block text-xs mb-1">{tr(lang, 'পর্যন্ত', 'To')}</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-2 text-xs" />
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleXLSX} className="inline-flex items-center gap-1.5 rounded-lg bg-[#064E3B] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer">
            <FileSpreadsheet className="h-4 w-4" /> Excel (.xlsx)
          </button>
          <button type="button" onClick={handleCSV} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium cursor-pointer">
            <FileText className="h-4 w-4" /> CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1729] text-[#D4AF37] px-3.5 py-2 text-xs font-semibold cursor-pointer">
            <Printer className="h-4 w-4" /> A4 PDF
          </button>
          <button type="button" onClick={() => void handleWhatsAppCopy()} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 text-[#064E3B] dark:text-emerald-400 px-3 py-2 text-xs font-medium cursor-pointer">
            <Share2 className="h-4 w-4" /> WhatsApp
          </button>
        </div>
      </div>

      {/* Printable Official Report Container */}
      <div className="print-container rounded-xl border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] p-6 space-y-5">
        <div className="border-b-2 border-[#064E3B] pb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#0B1729] dark:text-white">{COMPANY_INFO.companyName}</h2>
            <p className="text-sm font-semibold text-[#064E3B] dark:text-[#D4AF37]">{lang === 'bn' ? reportDef.bn : reportDef.en}</p>
          </div>
          <div className="text-right text-xs text-slate-500 font-mono">
            <div>{dateFrom} → {dateTo}</div>
            <div>{getDhakaNow().display}</div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.length === 0 ? (
                <tr><td colSpan={columns.length} className="p-8 text-center text-slate-500">{tr(lang, 'এই সময়কালে কোনো ডেটা নেই।', 'No records for selected filters.')}</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={i}>
                    {columns.map((c) => (
                      <td key={c} className="px-3 py-2 tabular-nums whitespace-nowrap">{String(r[c] ?? '')}</td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="print-only grid grid-cols-4 gap-6 pt-14 text-center text-xs">
          <div className="border-t border-slate-400 pt-2">Prepared By</div>
          <div className="border-t border-slate-400 pt-2">Checked By</div>
          <div className="border-t border-slate-400 pt-2">Approved By</div>
          <div className="border-t border-slate-400 pt-2">Received By</div>
        </div>
      </div>
    </div>
  );
};
