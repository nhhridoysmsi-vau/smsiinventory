import React, { useMemo, useState } from 'react';
import { Building2, FileSpreadsheet, FileText, Printer, Share2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { COMPANY_INFO, tr } from '../i18n/translations';
import { COMPANIES, COMPANY_LIST, TxStatus, TxType } from '../types/erp';
import { formatBDT, formatNumber, getCompanyMeta, getDhakaNow, normalizeCompanyId, unscaleMoney, unscaleQty } from '../utils/units';
import {
  buildWhatsAppSummary,
  exportRowsToCSV,
  exportRowsToXLSX,
} from '../services/exportService';
import { logAudit } from '../services/inventoryEngine';

type ReportKind =
  | 'company_comparison'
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
  { id: 'company_comparison', bn: 'কোম্পানি-ভিত্তিক তুলনা রিপোর্ট', en: 'Company Comparison Summary' },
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
  const {
    lang,
    activeCompany,
    setActiveCompany,
    stockBalances,
    transactions,
    verifications,
    correctionRequests,
    auditLogs,
    showToast,
  } = useERP();

  const [kind, setKind] = useState<ReportKind>('daily_stock');
  const [dateFrom, setDateFrom] = useState(getDhakaNow().date.slice(0, 7) + '-01');
  const [dateTo, setDateTo] = useState(getDhakaNow().date);

  const reportDef = REPORT_LIST.find((r) => r.id === kind)!;

  const companyFilteredBalances = useMemo(
    () =>
      activeCompany === 'all'
        ? stockBalances
        : stockBalances.filter((b) => normalizeCompanyId(b.companyId) === activeCompany),
    [stockBalances, activeCompany]
  );

  const companyFilteredTx = useMemo(
    () =>
      activeCompany === 'all'
        ? transactions
        : transactions.filter((t) => normalizeCompanyId(t.companyId) === activeCompany),
    [transactions, activeCompany]
  );

  const companyFilteredVerifications = useMemo(
    () =>
      activeCompany === 'all'
        ? verifications
        : verifications.filter((v) => normalizeCompanyId(v.companyId) === activeCompany),
    [verifications, activeCompany]
  );

  const companyComparison = useMemo(() => {
    const inRange = (d: string) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
    return COMPANY_LIST.map((co) => {
      const cBals = stockBalances.filter((b) => normalizeCompanyId(b.companyId) === co.id);
      const cTxs = transactions.filter((t) => normalizeCompanyId(t.companyId) === co.id);
      const cRangeTxs = cTxs.filter((t) => inRange(t.date) && t.status !== TxStatus.REVERSED);

      let purchaseBDTScaled = 0;
      let paidBDTScaled = 0;
      let dueBDTScaled = 0;
      let purchaseCount = 0;
      let issueCount = 0;
      let returnCount = 0;
      let damageCount = 0;

      for (const t of cRangeTxs) {
        if (t.type === TxType.PURCHASE) {
          purchaseCount++;
          const amt = t.totalAmountScaled || 0;
          purchaseBDTScaled += amt;
          if (t.paymentStatus === 'paid' || !t.paymentStatus) paidBDTScaled += amt;
          else dueBDTScaled += amt;
        } else if (t.type === TxType.ISSUE) {
          issueCount++;
        } else if (t.type === TxType.RETURN) {
          returnCount++;
        } else if ([TxType.DAMAGE, TxType.LOST, TxType.UNUSABLE, TxType.CONSUMED, TxType.WRITE_OFF].includes(t.type)) {
          damageCount++;
        }
      }

      const pendingReturns = cTxs.filter(
        (t) =>
          t.type === TxType.ISSUE &&
          t.status !== TxStatus.REVERSED &&
          t.isReturnable &&
          (t.returnedQtyScaled || 0) < t.qtyScaled
      ).length;

      const uniqueStockedItems = new Set(cBals.filter((b) => (b.usableScaled || 0) > 0).map((b) => b.itemId)).size;

      return {
        co,
        purchaseCount,
        purchaseBDTScaled,
        paidBDTScaled,
        dueBDTScaled,
        issueCount,
        returnCount,
        pendingReturns,
        damageCount,
        uniqueStockedItems,
      };
    });
  }, [stockBalances, transactions, dateFrom, dateTo]);

  const { columns, rows } = useMemo((): {
    columns: string[];
    rows: Array<Record<string, string | number>>;
  } => {
    const inRange = (d: string) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
    const coLabel = (cid?: string) => getCompanyMeta(cid).shortName;

    if (kind === 'company_comparison') {
      return {
        columns: [
          'Company',
          'Code',
          'Stocked_Items',
          'Purchases',
          'Purchase_BDT',
          'Paid_BDT',
          'Due_BDT',
          'Issues',
          'Returns',
          'Pending_Returns',
          'Damage_Loss',
        ],
        rows: companyComparison.map((c) => ({
          Company: c.co.name,
          Code: c.co.code,
          Stocked_Items: c.uniqueStockedItems,
          Purchases: c.purchaseCount,
          Purchase_BDT: unscaleMoney(c.purchaseBDTScaled),
          Paid_BDT: unscaleMoney(c.paidBDTScaled),
          Due_BDT: unscaleMoney(c.dueBDTScaled),
          Issues: c.issueCount,
          Returns: c.returnCount,
          Pending_Returns: c.pendingReturns,
          Damage_Loss: c.damageCount,
        })),
      };
    }
    if (kind === 'daily_stock' || kind === 'opening_closing') {
      return {
        columns: ['Company', 'Item', 'Location', 'Unit', 'Opening', 'Purchase', 'Issue', 'Return', 'Damage/Lost', 'Usable', 'Outstanding'],
        rows: companyFilteredBalances.map((b) => ({
          Company: coLabel(b.companyId),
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
      const list = companyFilteredTx.filter((t) => t.type === TxType.PURCHASE && t.status !== TxStatus.REVERSED && inRange(t.date));
      return {
        columns: ['Date', 'Company', 'TxNo', 'Supplier', 'Item', 'Qty', 'Unit', 'Rate_BDT', 'Total_BDT', 'Payment'],
        rows: list.map((t) => ({
          Date: t.date,
          Company: coLabel(t.companyId),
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
      const list = companyFilteredTx.filter((t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && inRange(t.date));
      return {
        columns: ['Date', 'Company', 'Challan', 'Vessel', 'Ghat', 'Recipient', 'Item', 'Qty', 'Unit'],
        rows: list.map((t) => ({
          Date: t.date,
          Company: coLabel(t.companyId),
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
      const list = companyFilteredTx.filter((t) => t.type === TxType.RETURN && inRange(t.date));
      return {
        columns: ['Date', 'Company', 'ReturnNo', 'RefChallan', 'Item', 'Qty', 'Unit', 'Condition', 'ReturnedBy'],
        rows: list.map((t) => ({
          Date: t.date,
          Company: coLabel(t.companyId),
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
      const list = companyFilteredTx.filter(
        (t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && (t.returnedQtyScaled || 0) < t.qtyScaled
      );
      return {
        columns: ['Date', 'Company', 'Challan', 'Recipient', 'Vessel', 'Item', 'Issued', 'Returned', 'Remaining', 'Unit', 'DueDate'],
        rows: list.map((t) => ({
          Date: t.date,
          Company: coLabel(t.companyId),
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
      const list = companyFilteredTx.filter(
        (t) =>
          [TxType.DAMAGE, TxType.LOST, TxType.UNUSABLE, TxType.CONSUMED, TxType.WRITE_OFF].includes(t.type) &&
          inRange(t.date)
      );
      return {
        columns: ['Date', 'Company', 'Type', 'Item', 'Qty', 'Unit', 'Location', 'Reason', 'Responsible'],
        rows: list.map((t) => ({
          Date: t.date,
          Company: coLabel(t.companyId),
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
        columns: ['Date', 'Company', 'Item', 'Location', 'System', 'Physical', 'Diff', 'Unit', 'Status', 'VerifiedBy'],
        rows: companyFilteredVerifications.map((v) => ({
          Date: v.date,
          Company: coLabel(v.companyId),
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
        columns: ['Type', 'Company', 'Reference', 'Reason', 'RequestedBy', 'Status'],
        rows: [
          ...companyFilteredVerifications.filter((v) => v.status === 'pending').map((v) => ({
            Type: 'Verification',
            Company: coLabel(v.companyId),
            Reference: v.itemName,
            Reason: v.reason || 'Stock mismatch',
            RequestedBy: v.verifiedByName || '—',
            Status: 'pending',
          })),
          ...correctionRequests.filter((c) => c.status === 'pending').map((c) => ({
            Type: 'Correction',
            Company: '—',
            Reference: c.txNumber,
            Reason: c.reason,
            RequestedBy: c.requestedByName || '—',
            Status: 'pending',
          })),
        ],
      };
    }
    const list = companyFilteredTx.filter((t) => inRange(t.date));
    return {
      columns: ['Date', 'Company', 'TxNo', 'Type', 'Item', 'Qty', 'Unit', 'Amount_BDT', 'VesselOrSupplier', 'Status'],
      rows: list.map((t) => ({
        Date: t.date,
        Company: coLabel(t.companyId),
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
  }, [kind, dateFrom, dateTo, companyComparison, companyFilteredBalances, companyFilteredTx, companyFilteredVerifications, correctionRequests, auditLogs]);

  const headerCompanyName =
    activeCompany === 'all' ? COMPANY_INFO.groupName : COMPANIES[activeCompany].name;
  const headerCompanyCode =
    activeCompany === 'all' ? 'SMSI & SQMS' : COMPANIES[activeCompany].code;
  const headerBorderClass =
    activeCompany === 'seaquant'
      ? 'border-[#0C4A6E]'
      : activeCompany === 'smsi'
        ? 'border-[#064E3B]'
        : 'border-[#081220]';
  const headerTitleColor =
    activeCompany === 'seaquant'
      ? 'text-[#0C4A6E] dark:text-sky-400'
      : 'text-[#064E3B] dark:text-[#D4AF37]';

  const handleXLSX = () => {
    const tag = activeCompany === 'all' ? 'ALL' : COMPANIES[activeCompany].code;
    exportRowsToXLSX(reportDef.en, rows, `${tag}_${kind}_${getDhakaNow().date}.xlsx`);
    if (profile) {
      void logAudit({
        user: profile,
        action: 'REPORT_EXPORTED_XLSX',
        entityType: 'report',
        summary: `[${tag}] Excel রিপোর্ট এক্সপোর্ট: ${reportDef.bn} (${rows.length} সারি)`,
      });
    }
    showToast('success', tr(lang, 'Excel (.xlsx) ফাইল ডাউনলোড হয়েছে।', 'Excel (.xlsx) exported.'));
  };

  const handleCSV = () => {
    const tag = activeCompany === 'all' ? 'ALL' : COMPANIES[activeCompany].code;
    exportRowsToCSV(rows, `${tag}_${kind}_${getDhakaNow().date}.csv`);
    showToast('success', tr(lang, 'CSV ফাইল ডাউনলোড হয়েছে।', 'CSV exported.'));
  };

  const handleWhatsAppCopy = async () => {
    const text = buildWhatsAppSummary({
      title: reportDef.bn,
      companyName: headerCompanyName,
      dateRange: `${dateFrom} → ${dateTo}`,
      highlights: [
        `কোম্পানি: ${headerCompanyName}`,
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
      {/* Side-by-side Company Comparison Strip */}
      <div className="no-print grid grid-cols-1 md:grid-cols-2 gap-4">
        {companyComparison.map((c) => {
          const isSelected = activeCompany === c.co.id;
          return (
            <button
              key={c.co.id}
              type="button"
              onClick={() => setActiveCompany(isSelected ? 'all' : c.co.id)}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                isSelected
                  ? c.co.id === 'seaquant'
                    ? 'border-[#0C4A6E] bg-sky-50/70 dark:bg-sky-950/30'
                    : 'border-[#064E3B] bg-emerald-50/70 dark:bg-emerald-950/30'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <div className={`text-sm font-bold truncate flex items-center gap-2 ${c.co.textClass}`}>
                    <Building2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">{c.co.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {c.co.code} · {dateFrom} → {dateTo}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                  {isSelected ? tr(lang, 'ফিল্টার সক্রিয়', 'Active Filter') : tr(lang, 'ফিল্টার করুন', 'Filter')}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'মোট ক্রয়', 'Purchased')}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                    {formatBDT(c.purchaseBDTScaled, lang)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'পরিশোধ / বাকি', 'Paid / Due')}</div>
                  <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
                    {formatBDT(c.paidBDTScaled, lang)}
                    {c.dueBDTScaled > 0 && (
                      <span className="block text-rose-600 dark:text-rose-400">
                        {tr(lang, 'বাকি:', 'Due:')} {formatBDT(c.dueBDTScaled, lang)}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'ইস্যু / রিটার্ন', 'Issue / Return')}</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatNumber(c.issueCount, lang, 0)} / {formatNumber(c.returnCount, lang, 0)}
                    {c.pendingReturns > 0 && (
                      <span className="block text-amber-600 dark:text-amber-400 font-normal">
                        {tr(lang, `বকেয়া: ${c.pendingReturns}`, `Due: ${c.pendingReturns}`)}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'মজুদ / নষ্ট', 'Stocked / Dmg')}</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                    {formatNumber(c.uniqueStockedItems, lang, 0)} /{' '}
                    <span className={c.damageCount > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>
                      {formatNumber(c.damageCount, lang, 0)}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters & Export Toolbar */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
          <label className="block text-xs font-bold mb-2">{tr(lang, 'রিপোর্ট নির্বাচন করুন (১৬টি)', 'Select Report (16)')}</label>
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
        <div className={`border-b-2 ${headerBorderClass} pb-3 flex flex-wrap items-end justify-between gap-2`}>
          <div>
            <h2 className="text-lg font-bold text-[#0B1729] dark:text-white">{headerCompanyName}</h2>
            <p className={`text-sm font-semibold ${headerTitleColor}`}>
              {headerCompanyCode} · {lang === 'bn' ? reportDef.bn : reportDef.en}
            </p>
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
                      <td
                        key={c}
                        className={`px-3 py-2 tabular-nums whitespace-nowrap ${
                          c === 'Company'
                            ? String(r[c]).includes('Seaquant')
                              ? 'text-sky-700 dark:text-sky-400 font-semibold'
                              : String(r[c]).includes('San Marine')
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : ''
                            : ''
                        }`}
                      >
                        {String(r[c] ?? '')}
                      </td>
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
