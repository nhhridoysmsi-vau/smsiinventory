import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { canPerform, tr } from '../i18n/translations';
import { useAuth } from '../context/AuthContext';
import {
  COMPANIES,
  COMPANY_LIST,
  InventoryItem,
  InventoryTransaction,
  NavRoute,
  StockBalance,
  TxStatus,
  TxType,
} from '../types/erp';
import {
  formatBDT,
  formatBDTPlain,
  formatNumber,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  normalizeCompanyId,
  unscaleMoney,
} from '../utils/units';

export type DrillDownKind =
  | 'purchases'
  | 'issues'
  | 'returns'
  | 'stock'
  | 'locations'
  | 'recipients';

interface LocationBreakdownRow {
  locationId: string;
  locationName: string;
  companies: Set<string>;
  itemCount: number;
  damagedCount: number;
  outstandingCount: number;
  items: { itemId: string; itemName: string; unit: string; companyId: string; usable: number; damaged: number; outstanding: number }[];
}

interface RecipientBreakdownRow {
  key: string;
  name: string;
  roleHint: string;
  companies: Set<string>;
  issueCount: number;
  challanCount: number;
  pendingReturns: number;
  lastDate: string;
  txs: InventoryTransaction[];
}

interface Props {
  kind: DrillDownKind;
  balances: StockBalance[];
  transactions: InventoryTransaction[];
  activeItems: InventoryItem[];
  unitGroups: { code: string; itemCount: number; totalUsableScaled: number; lowCount: number }[];
  latestRateMap: Map<string, { rateScaled: number; date: string }>;
  onClose: () => void;
  onNavigate: (route: NavRoute) => void;
  onNavigateWithParam: (route: NavRoute, param: string) => void;
  onPrintChallan: (challanNo: string, txs: InventoryTransaction[]) => void;
}

export const DashboardDrillDownModal: React.FC<Props> = ({
  kind,
  balances,
  transactions,
  activeItems,
  unitGroups,
  latestRateMap,
  onClose,
  onNavigate,
  onNavigateWithParam,
  onPrintChallan,
}) => {
  const { lang, activeCompany } = useERP();
  const { profile } = useAuth();
  const [search, setSearch] = useState('');
  const [returnTab, setReturnTab] = useState<'pending' | 'completed'>('pending');
  const [stockTab, setStockTab] = useState<'alerts' | 'units' | 'damaged'>('alerts');
  const [expandedLocation, setExpandedLocation] = useState<string | null>(null);
  const [expandedRecipient, setExpandedRecipient] = useState<string | null>(null);

  const today = getDhakaNow().date;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = search.trim().toLowerCase();

  // Purchases
  const purchases = useMemo(
    () =>
      transactions
        .filter((t) => t.type === TxType.PURCHASE && t.status !== TxStatus.REVERSED)
        .filter((t) => {
          if (!q) return true;
          const co = getCompanyMeta(t.companyId);
          return `${t.itemName} ${t.supplierName || ''} ${t.destLocationName || ''} ${t.txNumber} ${t.date} ${co.name} ${co.shortNameBn}`
            .toLowerCase()
            .includes(q);
        }),
    [transactions, q]
  );

  const purchaseSummary = useMemo(() => {
    let totalBDT = 0;
    let paidBDT = 0;
    let dueBDT = 0;
    const byCo: Record<string, number> = { smsi: 0, seaquant: 0 };
    for (const t of purchases) {
      const amt = t.totalAmountScaled || 0;
      totalBDT += amt;
      const cid = normalizeCompanyId(t.companyId);
      byCo[cid] = (byCo[cid] || 0) + amt;
      if (t.paymentStatus === 'paid' || !t.paymentStatus) paidBDT += amt;
      else if (t.paymentStatus === 'due') dueBDT += amt;
      else dueBDT += amt;
    }
    return { totalBDT, paidBDT, dueBDT, byCo };
  }, [purchases]);

  // Issues
  const issues = useMemo(
    () =>
      transactions
        .filter((t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED)
        .filter((t) => {
          if (!q) return true;
          const co = getCompanyMeta(t.companyId);
          return `${t.itemName} ${t.recipientName || ''} ${t.vesselName || ''} ${t.ghatName || ''} ${t.challanNo || ''} ${t.txNumber} ${t.date} ${co.name}`
            .toLowerCase()
            .includes(q);
        }),
    [transactions, q]
  );

  // Returns & Pending
  const pendingReturns = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === TxType.ISSUE &&
            t.status !== TxStatus.REVERSED &&
            t.isReturnable &&
            (t.returnedQtyScaled || 0) < t.qtyScaled
        )
        .filter((t) => {
          if (!q) return true;
          return `${t.itemName} ${t.recipientName || ''} ${t.vesselName || ''} ${t.challanNo || t.txNumber}`
            .toLowerCase()
            .includes(q);
        }),
    [transactions, q]
  );

  const completedReturns = useMemo(
    () =>
      transactions
        .filter((t) => t.type === TxType.RETURN)
        .filter((t) => {
          if (!q) return true;
          return `${t.itemName} ${t.recipientName || ''} ${t.challanNo || ''} ${t.txNumber}`
            .toLowerCase()
            .includes(q);
        }),
    [transactions, q]
  );

  // Stock Alerts
  const stockAlerts = useMemo(() => {
    const map = new Map<string, { usable: number; damaged: number }>();
    for (const b of balances) {
      const prev = map.get(b.itemId) || { usable: 0, damaged: 0 };
      prev.usable += b.usableScaled || 0;
      prev.damaged += b.damagedBucketScaled || 0;
      map.set(b.itemId, prev);
    }
    const low: { item: InventoryItem; usable: number; damaged: number }[] = [];
    const out: { item: InventoryItem; usable: number; damaged: number }[] = [];
    const dmg: { item: InventoryItem; usable: number; damaged: number }[] = [];
    for (const item of activeItems) {
      const s = map.get(item.id) || { usable: 0, damaged: 0 };
      if (q && !`${item.name} ${item.nameBn || ''} ${item.sku} ${item.baseUnitCode}`.toLowerCase().includes(q)) {
        continue;
      }
      if (s.usable <= 0) out.push({ item, ...s });
      else if (item.reorderLevelScaled && s.usable <= item.reorderLevelScaled) low.push({ item, ...s });
      if (s.damaged > 0) dmg.push({ item, ...s });
    }
    return { low, out, dmg };
  }, [activeItems, balances, q]);

  // Locations
  const locationRows = useMemo((): LocationBreakdownRow[] => {
    const map = new Map<string, LocationBreakdownRow>();
    for (const b of balances) {
      const key = b.locationId || b.locationName;
      const cur = map.get(key) || {
        locationId: key,
        locationName: b.locationName || b.locationId,
        companies: new Set<string>(),
        itemCount: 0,
        damagedCount: 0,
        outstandingCount: 0,
        items: [],
      };
      const cid = normalizeCompanyId(b.companyId);
      cur.companies.add(cid);
      if ((b.usableScaled || 0) > 0) cur.itemCount += 1;
      if ((b.damagedBucketScaled || 0) > 0) cur.damagedCount += 1;
      if ((b.outstandingReturnableScaled || 0) > 0) cur.outstandingCount += 1;
      if ((b.usableScaled || 0) !== 0 || (b.damagedBucketScaled || 0) !== 0 || (b.outstandingReturnableScaled || 0) !== 0) {
        cur.items.push({
          itemId: b.itemId,
          itemName: b.itemName,
          unit: b.unit,
          companyId: cid,
          usable: b.usableScaled || 0,
          damaged: b.damagedBucketScaled || 0,
          outstanding: b.outstandingReturnableScaled || 0,
        });
      }
      map.set(key, cur);
    }
    return Array.from(map.values())
      .filter((r) => {
        if (!q) return true;
        return `${r.locationName} ${r.items.map((i) => i.itemName).join(' ')}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.itemCount - a.itemCount);
  }, [balances, q]);

  // Recipients & Vessels
  const recipientRows = useMemo((): RecipientBreakdownRow[] => {
    const map = new Map<string, { row: RecipientBreakdownRow; challans: Set<string> }>();
    for (const t of transactions) {
      if (t.type !== TxType.ISSUE || t.status === TxStatus.REVERSED) continue;
      const primary = (t.recipientName || t.vesselName || t.ghatName || tr(lang, 'অনির্ধারিত', 'Unspecified')).trim();
      const subParts = [t.vesselName, t.ghatName, t.departmentName].filter((s) => s && s !== primary);
      const key = primary.toLowerCase();
      const existing = map.get(key) || {
        row: {
          key,
          name: primary,
          roleHint: subParts.join(' · '),
          companies: new Set<string>(),
          issueCount: 0,
          challanCount: 0,
          pendingReturns: 0,
          lastDate: t.date,
          txs: [],
        },
        challans: new Set<string>(),
      };
      existing.row.companies.add(normalizeCompanyId(t.companyId));
      existing.row.issueCount += 1;
      existing.challans.add(t.challanNo || t.txNumber);
      existing.row.challanCount = existing.challans.size;
      if (t.isReturnable && (t.returnedQtyScaled || 0) < t.qtyScaled) {
        existing.row.pendingReturns += 1;
      }
      if (t.date > existing.row.lastDate) existing.row.lastDate = t.date;
      if (!existing.row.roleHint && subParts.length > 0) existing.row.roleHint = subParts.join(' · ');
      existing.row.txs.push(t);
      map.set(key, existing);
    }
    return Array.from(map.values())
      .map((v) => v.row)
      .filter((r) => {
        if (!q) return true;
        return `${r.name} ${r.roleHint} ${r.txs.map((t) => t.itemName).join(' ')}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.pendingReturns - a.pendingReturns || b.issueCount - a.issueCount);
  }, [transactions, q, lang]);

  const titleMap: Record<DrillDownKind, { title: string; subtitle: string; route?: NavRoute; routeLabel?: string }> = {
    purchases: {
      title: tr(lang, 'মোট কেনা (স্টক-ইন) বিস্তারিত', 'Total Purchases Breakdown'),
      subtitle: tr(lang, 'কোম্পানি, সাপ্লায়ার, দর ও পরিশোধসহ সম্পূর্ণ তালিকা', 'Full list with company, supplier, rate & payment status'),
      route: canPerform(profile?.role, 'staff') ? 'purchase' : undefined,
      routeLabel: tr(lang, '+ নতুন ক্রয় এন্ট্রি', '+ New Purchase'),
    },
    issues: {
      title: tr(lang, 'মোট দেওয়া (ইস্যু) বিস্তারিত', 'Total Issues & Challans'),
      subtitle: tr(lang, 'কাকে, কোন ভেসেলে ও কোন কোম্পানি থেকে মাল দেওয়া হয়েছে', 'Complete record of who received what & from which company'),
      route: canPerform(profile?.role, 'staff') ? 'issue' : undefined,
      routeLabel: tr(lang, '+ নতুন ইস্যু', '+ New Issue'),
    },
    returns: {
      title: tr(lang, 'ফেরত ও বকেয়া মালামাল', 'Returns & Pending Due Items'),
      subtitle: tr(lang, 'এক ক্লিকে রিটার্ন এন্ট্রি করুন বা মেয়াদোত্তীর্ণ তালিকা দেখুন', 'Track overdue returnables or log a return in one click'),
      route: canPerform(profile?.role, 'staff') ? 'return' : undefined,
      routeLabel: tr(lang, 'রিটার্ন পাতা →', 'Go to Returns →'),
    },
    stock: {
      title: tr(lang, 'বর্তমান স্টক, ইউনিট ও সতর্কতা', 'Live Stock, Units & Alerts'),
      subtitle: tr(lang, 'ইউনিট কখনো মেশানো হয় না — লো-স্টক ও ক্ষতিগ্রস্ত তালিকা', 'Strictly separated by unit with low/out/damaged breakdown'),
      route: 'inventory',
      routeLabel: tr(lang, 'পূর্ণ লেজার →', 'Full Ledger →'),
    },
    locations: {
      title: tr(lang, 'কোথায় স্টক আছে (গুদাম ও জায়গা)', 'Stock by Location / Store'),
      subtitle: tr(lang, 'প্রতিটি গুদাম ও অফিসে কোন কোম্পানির কত মাল আছে', 'Exact item breakdown per store, office, or custom place'),
      route: canPerform(profile?.role, 'staff') ? 'transfer' : undefined,
      routeLabel: tr(lang, 'স্টক ট্রান্সফার →', 'Transfer Stock →'),
    },
    recipients: {
      title: tr(lang, 'কার কাছে মাল গেছে (গ্রহীতা / ভেসেল)', 'Recipients & Vessels Ledger'),
      subtitle: tr(lang, 'প্রতিটি ব্যক্তি, ভেসেল বা ঘাটের মোট চালান ও বকেয়া হিসাব', 'Total challans, last date & pending returns per recipient/vessel'),
      route: 'reports',
      routeLabel: tr(lang, 'বিস্তারিত রিপোর্ট →', 'View Reports →'),
    },
  };

  const meta = titleMap[kind];
  const companyBannerLabel =
    activeCompany === 'all'
      ? tr(lang, 'উভয় কোম্পানি (San Marine + Seaquant)', 'Both Companies (San Marine + Seaquant)')
      : COMPANIES[activeCompany].name;

  const renderCompanyInline = (cid?: string) => {
    const co = getCompanyMeta(cid);
    return (
      <span className={`font-semibold ${co.textClass}`}>
        {lang === 'bn' ? co.shortNameBn : co.shortName}
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="erp-modal w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl overflow-hidden animate-erp-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[var(--surface-bg)] px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {companyBannerLabel}
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 truncate">
              {meta.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{meta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {meta.route && meta.routeLabel && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate(meta.route!);
                }}
                className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-[#064E3B] hover:bg-[#043B2D] text-white px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {meta.routeLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Search & Sub-tabs */}
        <div className="px-5 sm:px-6 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-muted)]/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr(lang, 'এখানে খুঁজুন (নাম, কোম্পানি, চালান, গুদাম)...', 'Search here (item, company, challan, store)...')}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#064E3B]/40"
            />
          </div>

          {kind === 'returns' && (
            <div className="flex items-center gap-1 p-1 bg-[var(--surface-muted)] rounded-lg">
              <button
                type="button"
                onClick={() => setReturnTab('pending')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  returnTab === 'pending'
                    ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr(lang, `বকেয়া ফেরত (${pendingReturns.length})`, `Pending (${pendingReturns.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setReturnTab('completed')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  returnTab === 'completed'
                    ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr(lang, `সম্পন্ন রিটার্ন (${completedReturns.length})`, `Returned (${completedReturns.length})`)}
              </button>
            </div>
          )}

          {kind === 'stock' && (
            <div className="flex items-center gap-1 p-1 bg-[var(--surface-muted)] rounded-lg">
              <button
                type="button"
                onClick={() => setStockTab('alerts')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  stockTab === 'alerts'
                    ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr(lang, `লো / শেষ (${stockAlerts.low.length + stockAlerts.out.length})`, `Low / Out (${stockAlerts.low.length + stockAlerts.out.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setStockTab('units')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  stockTab === 'units'
                    ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr(lang, `ইউনিট (${unitGroups.length})`, `Units (${unitGroups.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setStockTab('damaged')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  stockTab === 'damaged'
                    ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tr(lang, `ক্ষতিগ্রস্ত (${stockAlerts.dmg.length})`, `Damaged (${stockAlerts.dmg.length})`)}
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* PURCHASES */}
          {kind === 'purchases' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                  <div className="text-[11px] text-slate-500">{tr(lang, 'মোট ক্রয় মূল্য', 'Total Bought')}</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatBDT(purchaseSummary.totalBDT, lang)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {formatNumber(purchases.length, lang, 0)} {tr(lang, 'টি এন্ট্রি', 'entries')}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                  <div className="text-[11px] text-slate-500">{tr(lang, 'পরিশোধ / বাকি', 'Paid / Due')}</div>
                  <div className="mt-1 text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatBDT(purchaseSummary.paidBDT, lang)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                    {tr(lang, 'বাকি:', 'Due:')} {formatBDT(purchaseSummary.dueBDT, lang)}
                  </div>
                </div>
                {COMPANY_LIST.map((co) => (
                  <div key={co.id} className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                    <div className={`text-[11px] font-semibold ${co.textClass}`}>
                      {lang === 'bn' ? co.shortNameBn : co.shortName}
                    </div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatBDT(purchaseSummary.byCo[co.id] || 0, lang)}
                    </div>
                  </div>
                ))}
              </div>

              {purchases.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">
                  {tr(lang, 'কোনো ক্রয় রেকর্ড পাওয়া যায়নি।', 'No purchase records found.')}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                  <table className="w-full text-xs">
                    <thead className="bg-[var(--surface-muted)]/70 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'তারিখ ও কোম্পানি', 'Date & Company')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'আইটেম', 'Item')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'সাপ্লায়ার ও গুদাম', 'Supplier & Store')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'পরিমাণ', 'Qty')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'দর ও মোট', 'Rate & Total')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'পেমেন্ট', 'Payment')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {purchases.map((t) => (
                        <tr key={t.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="font-mono tabular-nums text-slate-900 dark:text-white">{t.date}</div>
                            <div className="mt-0.5">{renderCompanyInline(t.companyId)} · <span className="font-mono text-slate-400">{t.txNumber}</span></div>
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-900 dark:text-white">{t.itemName}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                            <div>{t.supplierName || '—'}</div>
                            <div className="text-[11px] text-slate-400">{t.destLocationName || '—'}</div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {formatQty(t.qtyScaled, t.unit, lang)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-900 dark:text-white">{formatBDT(t.totalAmountScaled, lang)}</div>
                            <div className="text-[11px] text-slate-400">@{formatBDTPlain(unscaleMoney(t.unitPriceScaled), lang)}</div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap font-semibold">
                            <span
                              className={
                                t.paymentStatus === 'due'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : t.paymentStatus === 'partial'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {t.paymentStatus === 'due'
                                ? tr(lang, 'বাকি', 'Due')
                                : t.paymentStatus === 'partial'
                                  ? tr(lang, 'আংশিক', 'Partial')
                                  : tr(lang, 'পরিশোধ', 'Paid')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* ISSUES */}
          {kind === 'issues' && (
            <>
              {issues.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">
                  {tr(lang, 'কোনো ইস্যু রেকর্ড পাওয়া যায়নি।', 'No issue records found.')}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                  <table className="w-full text-xs">
                    <thead className="bg-[var(--surface-muted)]/70 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'তারিখ ও চালান', 'Date & Challan')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'কোম্পানি', 'Company')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'আইটেম', 'Item')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'গ্রহীতা / ভেসেল / ঘাট', 'Recipient / Vessel / Ghat')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'পরিমাণ', 'Qty')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'চালান', 'Challan')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {issues.map((t) => {
                        const cNo = t.challanNo || t.txNumber;
                        return (
                          <tr key={t.id} className="hover:bg-[var(--surface-hover)]">
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <div className="font-mono tabular-nums text-slate-900 dark:text-white">{t.date}</div>
                              <div className="font-mono text-[11px] text-slate-400">{cNo}</div>
                            </td>
                            <td className="px-3.5 py-2.5 whitespace-nowrap">{renderCompanyInline(t.companyId)}</td>
                            <td className="px-3.5 py-2.5">
                              <div className="font-medium text-slate-900 dark:text-white">{t.itemName}</div>
                              {t.isReturnable && (
                                <span className="text-[11px] text-amber-600 dark:text-amber-400">
                                  {(t.returnedQtyScaled || 0) >= t.qtyScaled
                                    ? tr(lang, 'ফেরত সম্পন্ন', 'Returned')
                                    : tr(lang, 'ফেরতযোগ্য (বাকি)', 'Returnable')}
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                              <div className="font-medium text-slate-800 dark:text-slate-200">{t.recipientName || '—'}</div>
                              <div className="text-[11px] text-slate-400">
                                {[t.vesselName, t.ghatName].filter(Boolean).join(' · ') || '—'}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                              {formatQty(t.qtyScaled, t.unit, lang)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  const sameChallan = transactions.filter((x) => (x.challanNo || x.txNumber) === cNo && x.type === TxType.ISSUE);
                                  onPrintChallan(cNo, sameChallan.length > 0 ? sameChallan : [t]);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-semibold hover:bg-[var(--surface-muted)] cursor-pointer"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {tr(lang, 'প্রিন্ট', 'Print')}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* RETURNS */}
          {kind === 'returns' && (
            <>
              {returnTab === 'pending' ? (
                pendingReturns.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-8">
                    {tr(lang, 'কোনো বকেয়া রিটার্ন নেই — সব মালামাল পরিশোধ আছে।', 'No pending returnable items!')}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                    <table className="w-full text-xs">
                      <thead className="bg-[var(--surface-muted)]/70 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'আইটেম ও কোম্পানি', 'Item & Company')}</th>
                          <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'কার কাছে আছে', 'Held By')}</th>
                          <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'ফেরতের শেষ তারিখ', 'Due Date')}</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'বাকি পরিমাণ', 'Remaining')}</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'কাজ', 'Action')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {pendingReturns.map((t) => {
                          const remain = t.qtyScaled - (t.returnedQtyScaled || 0);
                          const isOverdue = Boolean(t.expectedReturnDate && t.expectedReturnDate < today);
                          return (
                            <tr key={t.id} className="hover:bg-[var(--surface-hover)]">
                              <td className="px-3.5 py-2.5">
                                <div className="font-semibold text-slate-900 dark:text-white">{t.itemName}</div>
                                <div className="mt-0.5 text-[11px]">{renderCompanyInline(t.companyId)} · <span className="font-mono text-slate-400">{t.challanNo || t.txNumber}</span></div>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <div className="font-medium text-slate-800 dark:text-slate-200">{t.recipientName || '—'}</div>
                                <div className="text-[11px] text-slate-400">{t.vesselName || t.ghatName || '—'}</div>
                              </td>
                              <td className={`px-3.5 py-2.5 font-mono tabular-nums whitespace-nowrap ${isOverdue ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-600 dark:text-slate-300'}`}>
                                {t.expectedReturnDate || tr(lang, 'তারিখ নেই', 'No date')}
                                {isOverdue && <span className="block text-[10px] font-sans">{tr(lang, 'মেয়াদোত্তীর্ণ', 'Overdue')}</span>}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                                {formatQty(remain, t.unit, lang)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                {canPerform(profile?.role, 'staff') && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onNavigateWithParam('return', t.id);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#064E3B] text-white px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    {tr(lang, 'ফেরত নিন', 'Return')}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : completedReturns.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">
                  {tr(lang, 'এখনও কোনো রিটার্ন সম্পন্ন হয়নি।', 'No completed return records yet.')}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                  <table className="w-full text-xs">
                    <thead className="bg-[var(--surface-muted)]/70 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'তারিখ', 'Date')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'কোম্পানি', 'Company')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'আইটেম', 'Item')}</th>
                        <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'ফেরতদাতা', 'Returned By')}</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'পরিমাণ ও অবস্থা', 'Qty & Condition')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {completedReturns.map((t) => (
                        <tr key={t.id}>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums whitespace-nowrap">{t.date}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">{renderCompanyInline(t.companyId)}</td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-900 dark:text-white">{t.itemName}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">{t.recipientName || '—'}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-bold">{formatQty(t.qtyScaled, t.unit, lang)}</span>{' '}
                            <span className="text-slate-400">({t.condition || 'good'})</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* STOCK & ALERTS */}
          {kind === 'stock' && (
            <>
              {stockTab === 'units' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {unitGroups.map((u) => (
                    <div key={u.code} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">{u.code}</span>
                        <span className="text-slate-500 tabular-nums">{formatNumber(u.itemCount, lang, 0)} {tr(lang, 'আইটেম', 'items')}</span>
                      </div>
                      <div className="mt-1.5 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatQty(u.totalUsableScaled, u.code, lang)}
                      </div>
                      {u.lowCount > 0 && (
                        <div className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                          {tr(lang, `${u.lowCount}টি সতর্কতা`, `${u.lowCount} alerts`)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {stockTab === 'alerts' && (
                <div className="space-y-4">
                  {[...stockAlerts.out, ...stockAlerts.low].length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-8">
                      {tr(lang, 'সব আইটেমে পর্যাপ্ত স্টক রয়েছে।', 'All items are adequately stocked.')}
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                      <table className="w-full text-xs">
                        <thead className="bg-[var(--surface-muted)]/70 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3.5 py-2.5 text-left font-semibold">{tr(lang, 'আইটেম', 'Item')}</th>
                            <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'বর্তমান স্টক', 'Usable')}</th>
                            <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'পুনঃঅর্ডার সীমা', 'Min Level')}</th>
                            <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'সর্বশেষ দর', 'Last Rate')}</th>
                            <th className="px-3.5 py-2.5 text-right font-semibold">{tr(lang, 'অবস্থা', 'Status')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {[...stockAlerts.out, ...stockAlerts.low].map(({ item, usable }) => {
                            const rate = latestRateMap.get(item.id);
                            return (
                              <tr key={item.id}>
                                <td className="px-3.5 py-2.5">
                                  <div className="font-semibold text-slate-900 dark:text-white">{item.nameBn || item.name}</div>
                                  <div className="text-[11px] font-mono text-slate-400">{item.sku} · {item.baseUnitCode}</div>
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-bold">
                                  {formatQty(usable, item.baseUnitCode, lang)}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-500">
                                  {item.reorderLevelScaled ? formatQty(item.reorderLevelScaled, item.baseUnitCode, lang) : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-500">
                                  {rate ? `৳${formatBDTPlain(unscaleMoney(rate.rateScaled), lang)}` : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">
                                  <span className={usable <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}>
                                    {usable <= 0 ? tr(lang, 'স্টক শেষ', 'Out of stock') : tr(lang, 'লো-স্টক', 'Low stock')}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {stockTab === 'damaged' && (
                stockAlerts.dmg.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-8">
                    {tr(lang, 'কোনো ক্ষতিগ্রস্ত স্টক নেই।', 'No damaged stock recorded.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                    {stockAlerts.dmg.map(({ item, damaged, usable }) => (
                      <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{item.nameBn || item.name}</div>
                          <div className="text-[11px] font-mono text-slate-400">{item.sku} · {tr(lang, 'ভালো আছে:', 'Usable:')} {formatQty(usable, item.baseUnitCode, lang)}</div>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400">
                          {tr(lang, 'নষ্ট:', 'Dmg:')} {formatQty(damaged, item.baseUnitCode, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              )}
            </>
          )}

          {/* LOCATIONS */}
          {kind === 'locations' && (
            locationRows.length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-8">
                {tr(lang, 'এখনও কোনো গুদাম বা জায়গায় স্টক নেই।', 'No stock stored at any location yet.')}
              </p>
            ) : (
              <div className="space-y-3">
                {locationRows.map((loc) => {
                  const open = expandedLocation === loc.locationId;
                  return (
                    <div key={loc.locationId} className="rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedLocation(open ? null : loc.locationId)}
                        className="w-full px-4 py-3.5 bg-[var(--surface-bg)] hover:bg-[var(--surface-hover)] flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">{loc.locationName}</div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            {Array.from(loc.companies).map((cid) => (
                              <span key={cid}>{renderCompanyInline(cid)}</span>
                            ))}
                            <span>·</span>
                            <span className="tabular-nums">{formatNumber(loc.itemCount, lang, 0)} {tr(lang, 'টি আইটেম মজুদ', 'items stocked')}</span>
                            {loc.damagedCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-rose-600 dark:text-rose-400">{tr(lang, `${loc.damagedCount}টি নষ্ট`, `${loc.damagedCount} damaged`)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37]">
                          {open ? tr(lang, 'বন্ধ করুন', 'Hide') : tr(lang, 'আইটেম দেখুন', 'View Items')}
                        </span>
                      </button>
                      {open && (
                        <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--surface-muted)]/30">
                          {loc.items.map((it, idx) => (
                            <div key={`${it.itemId}-${it.companyId}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <span className="font-medium text-slate-900 dark:text-white">{it.itemName}</span>
                                <span className="ml-2 text-[11px]">{renderCompanyInline(it.companyId)}</span>
                              </div>
                              <div className="font-mono tabular-nums flex items-center gap-3 shrink-0">
                                <span className="font-bold text-slate-900 dark:text-white">{formatQty(it.usable, it.unit, lang)}</span>
                                {it.damaged > 0 && (
                                  <span className="text-rose-600 dark:text-rose-400">({tr(lang, 'নষ্ট:', 'Dmg:')} {formatQty(it.damaged, it.unit, lang)})</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* RECIPIENTS & VESSELS */}
          {kind === 'recipients' && (
            recipientRows.length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-8">
                {tr(lang, 'এখনও কোনো গ্রহীতা বা ভেসেলে মাল বিতরণ করা হয়নি।', 'No recipients or vessels recorded yet.')}
              </p>
            ) : (
              <div className="space-y-3">
                {recipientRows.map((rec) => {
                  const open = expandedRecipient === rec.key;
                  return (
                    <div key={rec.key} className="rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedRecipient(open ? null : rec.key)}
                        className="w-full px-4 py-3.5 bg-[var(--surface-bg)] hover:bg-[var(--surface-hover)] flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">{rec.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            {Array.from(rec.companies).map((cid) => (
                              <span key={cid}>{renderCompanyInline(cid)}</span>
                            ))}
                            {rec.roleHint && (
                              <>
                                <span>·</span>
                                <span className="truncate">{rec.roleHint}</span>
                              </>
                            )}
                            <span>·</span>
                            <span className="font-mono tabular-nums">{tr(lang, 'সর্বশেষ:', 'Last:')} {rec.lastDate}</span>
                          </div>
                        </div>
                        <div className="text-right text-xs shrink-0">
                          <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatNumber(rec.challanCount, lang, 0)} {tr(lang, 'চালান', 'challans')}
                          </div>
                          {rec.pendingReturns > 0 && (
                            <div className="text-amber-600 dark:text-amber-400 font-semibold">
                              {tr(lang, `${rec.pendingReturns}টি ফেরত বাকি`, `${rec.pendingReturns} due`)}
                            </div>
                          )}
                        </div>
                      </button>
                      {open && (
                        <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--surface-muted)]/30">
                          {rec.txs.slice(0, 20).map((t) => {
                            const remain = t.isReturnable ? Math.max(0, t.qtyScaled - (t.returnedQtyScaled || 0)) : 0;
                            return (
                              <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-900 dark:text-white truncate">{t.itemName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {t.date} · {renderCompanyInline(t.companyId)} · <span className="font-mono">{t.challanNo || t.txNumber}</span>
                                  </div>
                                </div>
                                <div className="text-right font-mono tabular-nums shrink-0">
                                  <div className="font-bold">{formatQty(t.qtyScaled, t.unit, lang)}</div>
                                  {remain > 0 && (
                                    <div className="text-[11px] text-amber-600 dark:text-amber-400">
                                      {tr(lang, 'বাকি:', 'Due:')} {formatQty(remain, t.unit, lang)}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
