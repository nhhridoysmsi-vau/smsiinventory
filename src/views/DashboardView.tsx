import React, { useMemo, useState } from 'react';
import {
  Boxes,
  ShoppingCart,
  ArrowUpRight,
  RotateCcw,
  Clock,
  TrendingUp,
  Search,
  Warehouse,
  ShieldCheck,
  QrCode,
  Zap,
  X,
  Scale,
  Banknote,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Users,
  Layers,
  Anchor,
  SlidersHorizontal,
  Building2,
  HelpCircle,
  MapPin,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { canPerform, ROLE_LABELS, tr, TX_TYPE_LABELS } from '../i18n/translations';
import {
  COMPANIES,
  COMPANY_LIST,
  InventoryItem,
  InventoryTransaction,
  MasterType,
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
  scaleMoney,
  unscaleMoney,
  unscaleQty,
} from '../utils/units';
import { seedInitialStarterData } from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';
import { DashboardDrillDownModal, DrillDownKind } from '../components/DashboardDrillDownModal';
import { DashboardGuideModal } from '../components/DashboardGuideModal';
import { PrintChallanModal } from '../components/PrintChallanModal';

const WAREHOUSE_IMG = '/src/assets/images/smsi_marine_warehouse_1797755417625.jpg';

type StockStatusFilter = 'all' | 'normal' | 'low' | 'out' | 'damaged';

interface AggregatedItemStock {
  usable: number;
  damaged: number;
  outstanding: number;
  companies: Set<string>;
  locations: {
    locationId: string;
    locationName: string;
    companyId: string;
    usable: number;
    damaged: number;
    outstanding: number;
  }[];
}

export const DashboardView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    setActiveCompany,
    items,
    units,
    masterData,
    stockBalances,
    transactions,
    setActiveRoute,
    navigateWithParam,
    showToast,
  } = useERP();

  const [seeding, setSeeding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [showAllRows, setShowAllRows] = useState(false);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [drillDown, setDrillDown] = useState<DrillDownKind | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [printChallan, setPrintChallan] = useState<{
    challanNo: string;
    txs: InventoryTransaction[];
  } | null>(null);

  const dhakaNow = getDhakaNow();
  const today = dhakaNow.date;
  const currentMonth = today.slice(0, 7);

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const warehouses = useMemo(
    () =>
      masterData.filter(
        (m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive
      ),
    [masterData]
  );

  // Filtered by global activeCompany
  const scopedBalances = useMemo(
    () =>
      activeCompany === 'all'
        ? stockBalances
        : stockBalances.filter((b) => normalizeCompanyId(b.companyId) === activeCompany),
    [stockBalances, activeCompany]
  );

  const scopedTransactions = useMemo(
    () =>
      activeCompany === 'all'
        ? transactions
        : transactions.filter((t) => normalizeCompanyId(t.companyId) === activeCompany),
    [transactions, activeCompany]
  );

  // Latest posted purchase unit price per item (global fallback + scoped preference)
  const latestRateGlobalMap = useMemo(() => {
    const map = new Map<string, { rateScaled: number; date: string }>();
    for (const t of transactions) {
      if (
        (t.type === TxType.PURCHASE || t.type === TxType.OPENING) &&
        t.status !== TxStatus.REVERSED &&
        (t.unitPriceScaled || 0) > 0
      ) {
        const existing = map.get(t.itemId);
        if (!existing || t.date >= existing.date) {
          map.set(t.itemId, { rateScaled: t.unitPriceScaled || 0, date: t.date });
        }
      }
    }
    return map;
  }, [transactions]);

  const latestRateMap = useMemo(() => {
    const map = new Map<string, { rateScaled: number; date: string }>();
    for (const t of scopedTransactions) {
      if (
        (t.type === TxType.PURCHASE || t.type === TxType.OPENING) &&
        t.status !== TxStatus.REVERSED &&
        (t.unitPriceScaled || 0) > 0
      ) {
        const existing = map.get(t.itemId);
        if (!existing || t.date >= existing.date) {
          map.set(t.itemId, { rateScaled: t.unitPriceScaled || 0, date: t.date });
        }
      }
    }
    // Fallback to global latest rate if item has no purchase in filtered company yet
    for (const [k, v] of latestRateGlobalMap.entries()) {
      if (!map.has(k)) map.set(k, v);
    }
    return map;
  }, [scopedTransactions, latestRateGlobalMap]);

  // Two-Company Side-by-Side Comparison (always computed across ALL data)
  const companyComparison = useMemo(() => {
    return COMPANY_LIST.map((co) => {
      const cBals = stockBalances.filter((b) => normalizeCompanyId(b.companyId) === co.id);
      const cTxs = transactions.filter((t) => normalizeCompanyId(t.companyId) === co.id);

      let estStockValueBDT = 0;
      const stockedItemIds = new Set<string>();
      let damagedCount = 0;
      for (const b of cBals) {
        const u = Math.max(0, b.usableScaled || 0);
        if (u > 0) stockedItemIds.add(b.itemId);
        if ((b.damagedBucketScaled || 0) > 0) damagedCount++;
        const r = latestRateGlobalMap.get(b.itemId);
        if (r && u > 0) estStockValueBDT += unscaleQty(u) * unscaleMoney(r.rateScaled);
      }

      let totalBoughtScaled = 0;
      let issueCount = 0;
      let pendingReturns = 0;
      for (const t of cTxs) {
        if (t.status === TxStatus.REVERSED) continue;
        if (t.type === TxType.PURCHASE) totalBoughtScaled += t.totalAmountScaled || 0;
        if (t.type === TxType.ISSUE) {
          issueCount++;
          if (t.isReturnable && (t.returnedQtyScaled || 0) < t.qtyScaled) pendingReturns++;
        }
      }

      return {
        co,
        estStockValueScaled: scaleMoney(estStockValueBDT),
        totalBoughtScaled,
        issueCount,
        pendingReturns,
        damagedCount,
        stockedItemsCount: stockedItemIds.size,
      };
    });
  }, [stockBalances, transactions, latestRateGlobalMap]);

  // Item-wise aggregated stock + per-warehouse/company breakdown
  const itemStockMap = useMemo(() => {
    const map = new Map<string, AggregatedItemStock>();
    for (const b of scopedBalances) {
      const prev = map.get(b.itemId) || {
        usable: 0,
        damaged: 0,
        outstanding: 0,
        companies: new Set<string>(),
        locations: [],
      };
      const usable = b.usableScaled || 0;
      const damaged = b.damagedBucketScaled || 0;
      const outstanding = b.outstandingReturnableScaled || 0;
      const cid = normalizeCompanyId(b.companyId);
      prev.usable += usable;
      prev.damaged += damaged;
      prev.outstanding += outstanding;
      if (usable !== 0 || damaged !== 0 || outstanding !== 0) {
        prev.companies.add(cid);
        prev.locations.push({
          locationId: b.locationId,
          locationName: b.locationName || b.locationId,
          companyId: cid,
          usable,
          damaged,
          outstanding,
        });
      }
      map.set(b.itemId, prev);
    }
    return map;
  }, [scopedBalances]);

  // Headline & valuation metrics
  const {
    lowStockItems,
    outOfStockItems,
    totalDamagedCount,
    estimatedStockValueScaled,
    unitGroups,
    categoryGroups,
  } = useMemo(() => {
    const low: InventoryItem[] = [];
    const out: InventoryItem[] = [];
    let dmgCount = 0;
    let totalValBDT = 0;

    const uMap = new Map<string, { code: string; itemCount: number; totalUsableScaled: number; lowCount: number }>();
    const cMap = new Map<string, { name: string; count: number; valueBDT: number }>();

    for (const item of activeItems) {
      const s = itemStockMap.get(item.id) || {
        usable: 0,
        damaged: 0,
        outstanding: 0,
        companies: new Set<string>(),
        locations: [],
      };
      const isOut = s.usable <= 0;
      const isLow = !isOut && Boolean(item.reorderLevelScaled && s.usable <= item.reorderLevelScaled);

      if (isOut) out.push(item);
      else if (isLow) low.push(item);
      if (s.damaged > 0) dmgCount++;

      const rateInfo = latestRateMap.get(item.id);
      const itemValBDT = rateInfo ? unscaleQty(Math.max(0, s.usable)) * unscaleMoney(rateInfo.rateScaled) : 0;
      totalValBDT += itemValBDT;

      const uEntry = uMap.get(item.baseUnitCode) || {
        code: item.baseUnitCode,
        itemCount: 0,
        totalUsableScaled: 0,
        lowCount: 0,
      };
      uEntry.itemCount += 1;
      uEntry.totalUsableScaled += Math.max(0, s.usable);
      if (isOut || isLow) uEntry.lowCount += 1;
      uMap.set(item.baseUnitCode, uEntry);

      const catKey = item.categoryName || tr(lang, 'অশ্রেণীবদ্ধ', 'Uncategorized');
      const cEntry = cMap.get(catKey) || { name: catKey, count: 0, valueBDT: 0 };
      cEntry.count += 1;
      cEntry.valueBDT += itemValBDT;
      cMap.set(catKey, cEntry);
    }

    return {
      lowStockItems: low,
      outOfStockItems: out,
      totalDamagedCount: dmgCount,
      estimatedStockValueScaled: scaleMoney(totalValBDT),
      unitGroups: Array.from(uMap.values()).sort((a, b) => b.itemCount - a.itemCount),
      categoryGroups: Array.from(cMap.values()).sort((a, b) => b.count - a.count),
    };
  }, [activeItems, itemStockMap, latestRateMap, lang]);

  // Whole-App headline stats
  const headlineStats = useMemo(() => {
    let totalBoughtScaled = 0;
    let totalPaidScaled = 0;
    let totalDueScaled = 0;
    let purchaseCount = 0;
    let issueCount = 0;
    let returnCount = 0;
    let todayPurchases = 0;
    let todayIssues = 0;
    let todayReturns = 0;
    let monthSpendScaled = 0;

    const challanSet = new Set<string>();
    const recipientSet = new Set<string>();

    for (const t of scopedTransactions) {
      if (t.status === TxStatus.REVERSED) continue;
      if (t.date === today) {
        if (t.type === TxType.PURCHASE) todayPurchases++;
        if (t.type === TxType.ISSUE) todayIssues++;
        if (t.type === TxType.RETURN) todayReturns++;
      }
      if (t.type === TxType.PURCHASE) {
        purchaseCount++;
        const amt = t.totalAmountScaled || 0;
        totalBoughtScaled += amt;
        if (t.date.startsWith(currentMonth)) monthSpendScaled += amt;
        if (t.paymentStatus === 'paid' || !t.paymentStatus) totalPaidScaled += amt;
        else totalDueScaled += amt;
      } else if (t.type === TxType.ISSUE) {
        issueCount++;
        challanSet.add(t.challanNo || t.txNumber);
        const rec = (t.recipientName || t.vesselName || t.ghatName || '').trim().toLowerCase();
        if (rec) recipientSet.add(rec);
      } else if (t.type === TxType.RETURN) {
        returnCount++;
      }
    }

    const activeLocationsSet = new Set<string>();
    for (const b of scopedBalances) {
      if ((b.usableScaled || 0) > 0 || (b.damagedBucketScaled || 0) > 0) {
        activeLocationsSet.add(b.locationId || b.locationName);
      }
    }

    return {
      totalBoughtScaled,
      totalPaidScaled,
      totalDueScaled,
      purchaseCount,
      issueCount,
      challanCount: challanSet.size,
      returnCount,
      recipientCount: recipientSet.size,
      activeLocationsCount: activeLocationsSet.size,
      todayPurchases,
      todayIssues,
      todayReturns,
      monthSpendScaled,
    };
  }, [scopedTransactions, scopedBalances, today, currentMonth]);

  // Warehouse summary counts
  const warehouseSummary = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; stockedItemCount: number; damagedItemCount: number; units: Set<string> }
    >();
    for (const w of warehouses) {
      map.set(w.id, {
        id: w.id,
        name: w.nameBn ? `${w.nameBn}` : w.name,
        stockedItemCount: 0,
        damagedItemCount: 0,
        units: new Set(),
      });
    }
    for (const b of scopedBalances) {
      const existing = map.get(b.locationId) || {
        id: b.locationId,
        name: b.locationName || b.locationId,
        stockedItemCount: 0,
        damagedItemCount: 0,
        units: new Set<string>(),
      };
      if ((b.usableScaled || 0) > 0) {
        existing.stockedItemCount += 1;
        existing.units.add(b.unit);
      }
      if ((b.damagedBucketScaled || 0) > 0) {
        existing.damagedItemCount += 1;
      }
      map.set(b.locationId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.stockedItemCount - a.stockedItemCount);
  }, [warehouses, scopedBalances]);

  // Filtered Stock Explorer rows
  const filteredStockRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeItems
      .map((item) => {
        const agg = itemStockMap.get(item.id) || {
          usable: 0,
          damaged: 0,
          outstanding: 0,
          companies: new Set<string>(),
          locations: [],
        };
        const locSlice =
          locationFilter === 'all'
            ? agg
            : {
                usable: agg.locations
                  .filter((l) => l.locationId === locationFilter)
                  .reduce((s, l) => s + l.usable, 0),
                damaged: agg.locations
                  .filter((l) => l.locationId === locationFilter)
                  .reduce((s, l) => s + l.damaged, 0),
                outstanding: agg.locations
                  .filter((l) => l.locationId === locationFilter)
                  .reduce((s, l) => s + l.outstanding, 0),
                companies: new Set(
                  agg.locations.filter((l) => l.locationId === locationFilter).map((l) => l.companyId)
                ),
                locations: agg.locations.filter((l) => l.locationId === locationFilter),
              };
        const isOut = locSlice.usable <= 0;
        const isLow = !isOut && Boolean(item.reorderLevelScaled && locSlice.usable <= item.reorderLevelScaled);
        const rateInfo = latestRateMap.get(item.id);
        const valueScaled = rateInfo
          ? scaleMoney(unscaleQty(Math.max(0, locSlice.usable)) * unscaleMoney(rateInfo.rateScaled))
          : 0;
        return { item, agg, locSlice, isOut, isLow, rateScaled: rateInfo?.rateScaled || 0, valueScaled };
      })
      .filter(({ item, locSlice, isOut, isLow }) => {
        if (unitFilter !== 'all' && item.baseUnitCode !== unitFilter) return false;
        if (locationFilter !== 'all' && locSlice.locations.length === 0 && !isOut) return false;
        if (statusFilter === 'normal' && (isOut || isLow)) return false;
        if (statusFilter === 'low' && !isLow) return false;
        if (statusFilter === 'out' && !isOut) return false;
        if (statusFilter === 'damaged' && locSlice.damaged <= 0) return false;
        if (q) {
          const hay = `${item.name} ${item.nameBn || ''} ${item.sku} ${item.categoryName || ''} ${item.baseUnitCode}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const scoreA = a.isOut ? 2 : a.isLow ? 1 : 0;
        const scoreB = b.isOut ? 2 : b.isLow ? 1 : 0;
        if (scoreA !== scoreB) return scoreB - scoreA;
        return (a.item.nameBn || a.item.name).localeCompare(b.item.nameBn || b.item.name);
      });
  }, [activeItems, itemStockMap, locationFilter, latestRateMap, searchQuery, unitFilter, statusFilter]);

  const displayedStockRows = showAllRows ? filteredStockRows : filteredStockRows.slice(0, 15);

  const overdueReturns = useMemo(
    () =>
      scopedTransactions.filter(
        (t) =>
          t.type === TxType.ISSUE &&
          t.status !== TxStatus.REVERSED &&
          t.isReturnable &&
          (t.returnedQtyScaled || 0) < t.qtyScaled &&
          t.expectedReturnDate &&
          t.expectedReturnDate < today
      ),
    [scopedTransactions, today]
  );

  const outstandingIssues = useMemo(
    () =>
      scopedTransactions.filter(
        (t) =>
          t.type === TxType.ISSUE &&
          t.status !== TxStatus.REVERSED &&
          t.isReturnable &&
          (t.returnedQtyScaled || 0) < t.qtyScaled
      ),
    [scopedTransactions]
  );

  const monthlyExpenseChart = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of scopedTransactions) {
      if (t.type === TxType.PURCHASE && t.status !== TxStatus.REVERSED) {
        const ym = t.date.slice(0, 7);
        map.set(ym, (map.get(ym) || 0) + unscaleMoney(t.totalAmountScaled));
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, amount]) => ({ month, amount: Math.round(amount) }));
  }, [scopedTransactions]);

  const vesselStats = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of scopedTransactions) {
      if (t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && t.vesselName) {
        m.set(t.vesselName, (m.get(t.vesselName) || 0) + 1);
      }
    }
    return Array.from(m.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [scopedTransactions]);

  const supplierExpenses = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of scopedTransactions) {
      if (t.type === TxType.PURCHASE && t.status !== TxStatus.REVERSED && t.supplierName) {
        m.set(t.supplierName, (m.get(t.supplierName) || 0) + unscaleMoney(t.totalAmountScaled));
      }
    }
    return Array.from(m.entries())
      .map(([name, amount]) => ({ name, amount: Math.round(amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  }, [scopedTransactions]);

  const selectedItemTx = useMemo(() => {
    if (!selectedItem) return [];
    return scopedTransactions
      .filter((t) => t.itemId === selectedItem.id && t.status !== TxStatus.REVERSED)
      .slice(0, 6);
  }, [selectedItem, scopedTransactions]);

  const handleSeedStarter = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      const res = await seedInitialStarterData(profile);
      showToast(
        'success',
        res.created > 0
          ? tr(
              lang,
              `প্রাথমিক ${res.created}টি ইউনিট ও গুদাম প্রস্তুত হয়েছে!`,
              `Initialized ${res.created} starter units & master records.`
            )
          : tr(lang, 'প্রাথমিক সেটআপ আগেই সম্পন্ন করা হয়েছে।', 'Starter setup already completed.')
      );
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setSeeding(false);
    }
  };

  const needsSetup =
    units.length === 0 && masterData.length === 0 && canPerform(profile?.role, 'admin');

  const userInitials = (profile?.fullName || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s.charAt(0).toUpperCase())
    .join('');

  const greetingText = useMemo(() => {
    const hour = Number(dhakaNow.time.split(':')[0] || '12');
    if (hour < 12) return tr(lang, 'শুভ সকাল', 'Good morning');
    if (hour < 17) return tr(lang, 'শুভ অপরাহ্ণ', 'Good afternoon');
    return tr(lang, 'শুভ সন্ধ্যা', 'Good evening');
  }, [dhakaNow.time, lang]);

  const heroGradient =
    activeCompany === 'seaquant'
      ? 'from-[#081220]/96 via-[#0C4A6E]/88 to-[#0369A1]/74'
      : activeCompany === 'smsi'
        ? 'from-[#081220]/96 via-[#081220]/84 to-[#064E3B]/78'
        : 'from-[#081220]/96 via-[#081220]/86 to-[#064E3B]/72';

  const heroCompanyLabel =
    activeCompany === 'all'
      ? 'SAN MARINE & SEAQUANT MARINE'
      : COMPANIES[activeCompany].name.toUpperCase();

  const heroAccentColor = activeCompany === 'seaquant' ? 'text-[#38BDF8]' : 'text-[#D4AF37]';
  const chartColorHex = activeCompany === 'seaquant' ? '#0C4A6E' : '#064E3B';
  const barColorHex = activeCompany === 'seaquant' ? '#0284C7' : '#0F766E';
  const maxCategoryCount = Math.max(1, ...categoryGroups.map((c) => c.count));

  const renderCompanyInline = (cid?: string) => {
    const co = getCompanyMeta(cid);
    return (
      <span className={`font-semibold ${co.textClass}`}>
        {lang === 'bn' ? co.shortNameBn : co.shortName}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Executive Company-Aware Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E324D]/70 bg-[#081220] text-white shadow-[var(--shadow-card)]">
        <img
          src={WAREHOUSE_IMG}
          alt="Marine Survey & Inspection Warehouse"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div
          className={`absolute inset-0 bg-gradient-to-r ${heroGradient}`}
          aria-hidden="true"
        />
        <div className="relative z-10 p-6 lg:p-8 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            {profile?.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={profile.fullName}
                referrerPolicy="no-referrer"
                className="h-14 w-14 lg:h-16 lg:w-16 rounded-xl object-cover shrink-0 ring-2 ring-[#D4AF37]/50"
              />
            ) : (
              <div className="h-14 w-14 lg:h-16 lg:w-16 rounded-xl bg-[#0F766E] text-white flex items-center justify-center text-lg font-bold shrink-0 ring-2 ring-[#D4AF37]/40">
                {userInitials}
              </div>
            )}
            <div className="min-w-0 space-y-1.5">
              <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold ${heroAccentColor}`}>
                <span>{heroCompanyLabel}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-slate-300 tabular-nums">{today}</span>
              </div>
              <h2 className="text-2xl lg:text-[28px] font-bold tracking-tight text-white leading-tight text-balance">
                {greetingText}, {profile?.fullName || tr(lang, 'ব্যবহারকারী', 'User')}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
                <span className="font-medium text-white/95">
                  {profile?.role ? ROLE_LABELS[profile.role][lang] : ''}
                </span>
                {profile?.designation && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span>{profile.designation}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="truncate">{profile?.email}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canPerform(profile?.role, 'staff') && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveRoute('quick_entry')}
                  className="px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#c59f2a] text-sm font-bold text-[#081220] transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Zap className="h-4 w-4" />
                  {tr(lang, 'সহজ এন্ট্রি (কিনুন / দিন)', 'Simple Entry')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRoute('purchase')}
                  className="px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 border border-white/20 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tr(lang, '+ ক্রয়', '+ Purchase')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRoute('issue')}
                  className="px-4 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/15 text-sm font-medium text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tr(lang, '+ ইস্যু', '+ Issue')}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="px-3.5 py-2.5 rounded-lg bg-white/8 hover:bg-white/16 border border-white/20 text-sm font-medium text-slate-100 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <HelpCircle className="h-4 w-4 text-[#D4AF37]" />
              {tr(lang, 'সহজ গাইড', 'Guide')}
            </button>
            <button
              type="button"
              onClick={() => setActiveRoute('qr_center')}
              className="px-3 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/15 text-sm font-medium text-slate-100 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <QrCode className="h-4 w-4 text-emerald-300" />
              QR
            </button>
          </div>
        </div>
      </section>

      {/* One-Time Initial Setup Callout */}
      {needsSetup && (
        <div className="erp-card rounded-xl border-amber-300/80 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-900/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
              {tr(lang, 'প্রথমবার ইউনিট ও গুদাম সেটআপ করুন', 'One-Time Initial Setup Recommended')}
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300 max-w-2xl">
              {tr(
                lang,
                'KG, G, PCS, LTR, M, Box, Packet সহ ১৬টি পরিমাপ ইউনিট, প্রধান গুদাম এবং প্রাথমিক ক্যাটাগরি এক ক্লিকে তৈরি করে নিন।',
                'Create 16 standard measurement units (KG, PCS, LTR, M, Box, Packet, etc.), starter warehouses, and categories in one click.'
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedStarter()}
            className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043B2D] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
          >
            {seeding
              ? tr(lang, 'সেটআপ হচ্ছে...', 'Initializing...')
              : tr(lang, 'ইউনিট ও গুদাম চালু করুন', 'Initialize Units & Stores')}
          </button>
        </div>
      )}

      {/* 2. Two-Company Comparison Strip (click to switch company) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {companyComparison.map((c) => {
          const isSelected = activeCompany === c.co.id;
          return (
            <button
              key={c.co.id}
              type="button"
              onClick={() => setActiveCompany(isSelected ? 'all' : c.co.id)}
              className={`erp-card rounded-xl p-5 text-left transition-all cursor-pointer ${
                isSelected
                  ? c.co.id === 'seaquant'
                    ? 'border-[#0C4A6E] ring-1 ring-[#0C4A6E]/30 bg-sky-50/50 dark:bg-sky-950/25'
                    : 'border-[#064E3B] ring-1 ring-[#064E3B]/30 bg-emerald-50/50 dark:bg-emerald-950/25'
                  : 'hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={`text-sm font-bold flex items-center gap-2 ${c.co.textClass}`}>
                    <Building2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">{c.co.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {c.co.code} · {isSelected ? tr(lang, 'এই কোম্পানির হিসাব দেখাচ্ছে (বন্ধ করতে ক্লিক করুন)', 'Showing this company only (click to show all)') : tr(lang, 'শুধু এই কোম্পানি দেখতে ক্লিক করুন', 'Click to filter by this company')}
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-slate-400 shrink-0">{c.co.code}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'বর্তমান স্টক মূল্য', 'Live Stock Value')}</div>
                  <div className="mt-0.5 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {formatBDT(c.estStockValueScaled, lang)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'মোট কেনা', 'Total Bought')}</div>
                  <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatBDT(c.totalBoughtScaled, lang)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'ইস্যু / বকেয়া', 'Issues / Due')}</div>
                  <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatNumber(c.issueCount, lang, 0)}{' '}
                    <span className="text-slate-400">/</span>{' '}
                    <span className={c.pendingReturns > 0 ? 'text-amber-600 dark:text-amber-400' : ''}>
                      {formatNumber(c.pendingReturns, lang, 0)}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{tr(lang, 'মজুদ / নষ্ট', 'Stocked / Dmg')}</div>
                  <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {formatNumber(c.stockedItemsCount, lang, 0)}{' '}
                    <span className="text-slate-400">/</span>{' '}
                    <span className={c.damagedCount > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>
                      {formatNumber(c.damagedCount, lang, 0)}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* 3. Whole-App Picture — 6 Clickable Headline Cards (Open Full Drill-Down Modals!) */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {tr(lang, 'পুরো অ্যাপের একনজর চিত্র — যেকোনো শিরোনামে ক্লিক করে ভেতরের সব বিস্তারিত দেখুন', 'Whole-App Snapshot — Click any headline for full details')}
          </h3>
          {activeCompany !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveCompany('all')}
              className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              {tr(lang, 'উভয় কোম্পানি দেখান', 'Show Both Companies')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* 1. Purchases */}
          <button
            type="button"
            onClick={() => setDrillDown('purchases')}
            className="erp-card rounded-xl p-5 text-left hover:border-[#064E3B]/60 dark:hover:border-emerald-500/50 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'মোট কেনা (স্টক-ইন)', 'Total Purchases (In)')}
              </span>
              <ShoppingCart className="h-4 w-4 text-[#064E3B] dark:text-emerald-400 shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white truncate">
              {formatBDT(headlineStats.totalBoughtScaled, lang)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className="truncate tabular-nums">
                {formatNumber(headlineStats.purchaseCount, lang, 0)} {tr(lang, 'এন্ট্রি', 'entries')}
                {headlineStats.totalDueScaled > 0
                  ? ` · ${tr(lang, 'বাকি:', 'Due:')} ${formatBDT(headlineStats.totalDueScaled, lang)}`
                  : ` · ${tr(lang, 'আজ:', 'Today:')} ${formatNumber(headlineStats.todayPurchases, lang, 0)}`}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>

          {/* 2. Issues */}
          <button
            type="button"
            onClick={() => setDrillDown('issues')}
            className="erp-card rounded-xl p-5 text-left hover:border-[#0F766E]/60 dark:hover:border-teal-400/50 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'মোট দেওয়া (ইস্যু)', 'Total Issued (Out)')}
              </span>
              <ArrowUpRight className="h-4 w-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatNumber(headlineStats.challanCount, lang, 0)}{' '}
              <span className="text-sm font-sans font-medium text-slate-500">
                {tr(lang, 'চালান', 'challans')}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className="truncate tabular-nums">
                {formatNumber(headlineStats.issueCount, lang, 0)} {tr(lang, 'টি আইটেম লাইন', 'lines')} ·{' '}
                {tr(lang, 'আজ:', 'Today:')} {formatNumber(headlineStats.todayIssues, lang, 0)}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>

          {/* 3. Returns & Due */}
          <button
            type="button"
            onClick={() => setDrillDown('returns')}
            className="erp-card rounded-xl p-5 text-left hover:border-amber-500/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'ফেরত ও বকেয়া', 'Returns & Pending Due')}
              </span>
              <RotateCcw
                className={`h-4 w-4 shrink-0 ${
                  overdueReturns.length > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatNumber(outstandingIssues.length, lang, 0)}{' '}
              <span className="text-sm font-sans font-medium text-slate-500">
                {tr(lang, 'টি বাকি', 'pending')}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className={`truncate ${overdueReturns.length > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}`}>
                {overdueReturns.length > 0
                  ? tr(lang, `${overdueReturns.length}টি মেয়াদোত্তীর্ণ · সম্পন্ন ${headlineStats.returnCount}`, `${overdueReturns.length} overdue · ${headlineStats.returnCount} returned`)
                  : tr(lang, `সম্পন্ন রিটার্ন: ${headlineStats.returnCount}টি`, `${headlineStats.returnCount} completed returns`)}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>

          {/* 4. Live Stock & Value */}
          <button
            type="button"
            onClick={() => setDrillDown('stock')}
            className="erp-card rounded-xl p-5 text-left hover:border-teal-500/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'বর্তমান স্টক ও মূল্য', 'Live Stock & Value')}
              </span>
              <Banknote className="h-4 w-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white truncate">
              {formatBDT(estimatedStockValueScaled, lang)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className="truncate tabular-nums">
                {tr(
                  lang,
                  `লো: ${lowStockItems.length} · শেষ: ${outOfStockItems.length} · নষ্ট: ${totalDamagedCount}`,
                  `Low: ${lowStockItems.length} · Out: ${outOfStockItems.length} · Dmg: ${totalDamagedCount}`
                )}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>

          {/* 5. Locations */}
          <button
            type="button"
            onClick={() => setDrillDown('locations')}
            className="erp-card rounded-xl p-5 text-left hover:border-emerald-600/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'কোথায় স্টক আছে (গুদাম/জায়গা)', 'Stock Places / Stores')}
              </span>
              <MapPin className="h-4 w-4 text-[#064E3B] dark:text-emerald-400 shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatNumber(headlineStats.activeLocationsCount, lang, 0)}{' '}
              <span className="text-sm font-sans font-medium text-slate-500">
                {tr(lang, 'টি জায়গা', 'places')}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className="truncate">
                {tr(lang, 'প্রতিটি গুদামে কোন কোম্পানির কত মাল দেখুন', 'Inspect stock per store & company')}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>

          {/* 6. Recipients & Vessels */}
          <button
            type="button"
            onClick={() => setDrillDown('recipients')}
            className="erp-card rounded-xl p-5 text-left hover:border-sky-600/60 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr(lang, 'কার কাছে মাল গেছে (গ্রহীতা/ভেসেল)', 'Recipients & Vessels')}
              </span>
              <Users className="h-4 w-4 text-sky-700 dark:text-sky-400 shrink-0" />
            </div>
            <div className="mt-2.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatNumber(headlineStats.recipientCount, lang, 0)}{' '}
              <span className="text-sm font-sans font-medium text-slate-500">
                {tr(lang, 'জন / ভেসেল', 'recipients')}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
              <span className="truncate">
                {tr(lang, 'ব্যক্তি, ভেসেল ও ঘাট-ভিত্তিক চালান ও বকেয়া', 'Ledger by person, vessel, or ghat')}
              </span>
              <ChevronRight className="h-4 w-4 opacity-50 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>
        </div>
      </section>

      {/* 4. Unit-Wise Stock Summary (KG / PCS / LTR strictly separated!) */}
      {unitGroups.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                {tr(lang, 'ইউনিট-ভিত্তিক স্টক সারসংক্ষেপ', 'Stock Summary by Unit')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  lang,
                  'কেজি, পিস, লিটার ও অন্যান্য ইউনিট কখনোই একসাথে যোগ করা হয় না — যেকোনো ইউনিটে ক্লিক করে নিচে ফিল্টার করুন',
                  'KG, PCS, LTR and other units are never mixed — click any unit to filter below'
                )}
              </p>
            </div>
            {unitFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setUnitFilter('all')}
                className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer whitespace-nowrap"
              >
                {tr(lang, 'সব ইউনিট দেখান', 'Show All Units')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {unitGroups.map((ug) => {
              const active = unitFilter === ug.code;
              return (
                <button
                  key={ug.code}
                  type="button"
                  onClick={() => setUnitFilter(active ? 'all' : ug.code)}
                  className={`rounded-xl border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#064E3B] border-[#064E3B] text-white'
                      : 'bg-[var(--surface-bg)] border-[var(--border-subtle)] hover:border-[#064E3B]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-mono font-bold ${
                        active ? 'text-[#D4AF37]' : 'text-[#0F766E] dark:text-teal-400'
                      }`}
                    >
                      {ug.code}
                    </span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        active ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatNumber(ug.itemCount, lang, 0)} {tr(lang, 'টি', 'items')}
                    </span>
                  </div>
                  <div
                    className={`mt-1.5 text-base font-bold font-mono tabular-nums truncate ${
                      active ? 'text-white' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatQty(ug.totalUsableScaled, ug.code, lang)}
                  </div>
                  {ug.lowCount > 0 && (
                    <div
                      className={`mt-0.5 text-[11px] ${
                        active ? 'text-amber-200' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {tr(lang, `${ug.lowCount}টি সতর্কতা`, `${ug.lowCount} alerts`)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Complete Live Stock Inventory Explorer */}
      <section className="erp-card rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-[var(--border-subtle)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {tr(lang, 'বর্তমান সম্পূর্ণ স্টক তালিকা', 'Complete Live Stock Inventory')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  lang,
                  `মোট ${filteredStockRows.length}টি আইটেম · যেকোনো সারিতে ক্লিক করলে কোম্পানি ও গুদাম-ভিত্তিক বিস্তারিত দেখা যাবে`,
                  `Showing ${filteredStockRows.length} item(s) · Click any row for company & store breakdown`
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveRoute('inventory')}
                className="px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[var(--surface-hover)] whitespace-nowrap cursor-pointer"
              >
                {tr(lang, 'পূর্ণ লেজার →', 'Full Ledger →')}
              </button>
              {canPerform(profile?.role, 'admin') && (
                <button
                  type="button"
                  onClick={() => setActiveRoute('master_data')}
                  className="px-3.5 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043B2D] whitespace-nowrap cursor-pointer"
                >
                  {tr(lang, '+ নতুন আইটেম', '+ Add Item')}
                </button>
              )}
            </div>
          </div>

          {/* Search & Interactive Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr(lang, 'আইটেম, SKU, ক্যাটাগরি বা ইউনিট খুঁজুন...', 'Search item, SKU, category, or unit...')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/50 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[var(--surface-muted)] rounded-lg overflow-x-auto max-w-full">
                {(
                  [
                    ['all', tr(lang, 'সব', 'All')],
                    ['normal', tr(lang, 'পর্যাপ্ত', 'Normal')],
                    ['low', tr(lang, 'লো-স্টক', 'Low')],
                    ['out', tr(lang, 'শেষ', 'Out')],
                    ['damaged', tr(lang, 'ক্ষতিগ্রস্ত', 'Damaged')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      statusFilter === key
                        ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400 hidden sm:block" />
                <select
                  aria-label={tr(lang, 'গুদাম ফিল্টার', 'Filter by warehouse')}
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="all">{tr(lang, 'সব জায়গা / গুদাম', 'All Places')}</option>
                  {warehouseSummary.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={tr(lang, 'ইউনিট ফিল্টার', 'Filter by unit')}
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-mono font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="all">{tr(lang, 'সব ইউনিট', 'All Units')}</option>
                  {unitGroups.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {activeItems.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Boxes className="h-9 w-9 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {tr(lang, 'এখনও কোনো আইটেম যুক্ত করা হয়নি।', 'No inventory items have been added yet.')}
            </p>
            {canPerform(profile?.role, 'admin') && (
              <button
                type="button"
                onClick={() => setActiveRoute('master_data')}
                className="inline-flex items-center rounded-lg bg-[#064E3B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
              >
                {tr(lang, 'প্রথম আইটেম যোগ করুন', 'Add First Item')}
              </button>
            )}
          </div>
        ) : filteredStockRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {tr(lang, 'আপনার ফিল্টার অনুযায়ী কোনো আইটেম পাওয়া যায়নি।', 'No items match the current search or filter.')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setUnitFilter('all');
                setLocationFilter('all');
              }}
              className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              {tr(lang, 'ফিল্টার রিসেট করুন', 'Reset Filters')}
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[var(--surface-muted)]/70 text-xs text-slate-500 dark:text-slate-400 border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">{tr(lang, 'আইটেম ও SKU', 'Item & SKU')}</th>
                    <th className="px-4 py-3 text-left font-semibold">{tr(lang, 'কোম্পানি ও গুদাম', 'Company & Stores')}</th>
                    <th className="px-4 py-3 text-right font-semibold">{tr(lang, 'ব্যবহারযোগ্য স্টক', 'Usable Stock')}</th>
                    <th className="px-4 py-3 text-right font-semibold">{tr(lang, 'বকেয়া / ক্ষতিগ্রস্ত', 'Due / Damaged')}</th>
                    <th className="px-4 py-3 text-right font-semibold">{tr(lang, 'দর ও আনুমানিক মূল্য', 'Rate & Est. Value')}</th>
                    <th className="px-5 py-3 text-right font-semibold">{tr(lang, 'অবস্থা', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {displayedStockRows.map(({ item, locSlice, isOut, isLow, rateScaled, valueScaled }) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      className="hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                          {item.nameBn || item.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono">{item.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-medium text-[#0F766E] dark:text-teal-400">
                            {item.baseUnitCode}
                          </span>
                          {item.categoryName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[140px]">{item.categoryName}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {locSlice.companies.size > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 mb-0.5">
                            {Array.from(locSlice.companies).map((cid) => (
                              <span key={cid}>{renderCompanyInline(cid)}</span>
                            ))}
                          </div>
                        )}
                        <div className="text-slate-500 dark:text-slate-400 line-clamp-1">
                          {locSlice.locations.length > 0
                            ? locSlice.locations
                                .map(
                                  (l) =>
                                    `${l.locationName}: ${formatQty(l.usable, item.baseUnitCode, lang)}`
                                )
                                .join(' · ')
                            : tr(lang, 'কোনো গুদামে স্টক নেই', 'Not stocked')}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {formatQty(locSlice.usable, item.baseUnitCode, lang)}
                        </div>
                        {item.reorderLevelScaled ? (
                          <div className="text-[11px] font-mono tabular-nums text-slate-400">
                            {tr(lang, 'মিনিমাম:', 'Min:')} {formatQty(item.reorderLevelScaled, item.baseUnitCode, lang)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs font-mono tabular-nums">
                        {locSlice.outstanding > 0 ? (
                          <div className="text-amber-600 dark:text-amber-400 font-medium">
                            {tr(lang, 'ফেরত:', 'Due:')} {formatQty(locSlice.outstanding, item.baseUnitCode, lang)}
                          </div>
                        ) : null}
                        {locSlice.damaged > 0 ? (
                          <div className="text-rose-600 dark:text-rose-400 font-medium">
                            {tr(lang, 'নষ্ট:', 'Dmg:')} {formatQty(locSlice.damaged, item.baseUnitCode, lang)}
                          </div>
                        ) : null}
                        {locSlice.outstanding === 0 && locSlice.damaged === 0 && (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        {rateScaled > 0 ? (
                          <>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">
                              {formatBDT(valueScaled, lang)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              @{formatBDTPlain(unscaleMoney(rateScaled), lang)}/{item.baseUnitCode}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right text-xs font-semibold whitespace-nowrap">
                        {isOut ? (
                          <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                            <XCircle className="h-3.5 w-3.5" />
                            {tr(lang, 'স্টক শেষ', 'Out of stock')}
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <AlertCircle className="h-3.5 w-3.5" />
                            {tr(lang, 'লো-স্টক', 'Low stock')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#064E3B] dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {tr(lang, 'পর্যাপ্ত', 'Normal')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredStockRows.length > 15 && (
              <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between bg-[var(--surface-muted)]/30">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    lang,
                    `${displayedStockRows.length} / ${filteredStockRows.length} টি আইটেম দেখানো হচ্ছে`,
                    `Showing ${displayedStockRows.length} of ${filteredStockRows.length} items`
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllRows(!showAllRows)}
                  className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
                >
                  {showAllRows
                    ? tr(lang, 'সংক্ষিপ্ত করুন', 'Show Less')
                    : tr(lang, `সবগুলো আইটেম দেখুন (${filteredStockRows.length})`, `View All Items (${filteredStockRows.length})`)}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* 6. Warehouse-Wise Snapshot Strip */}
      {warehouseSummary.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Warehouse className="h-4 w-4 text-[#064E3B] dark:text-emerald-400" />
              {tr(lang, 'গুদাম ও অফিস-ভিত্তিক অবস্থান', 'Warehouse & Store Overview')}
            </h3>
            {locationFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setLocationFilter('all')}
                className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
              >
                {tr(lang, 'ফিল্টার সরান', 'Clear Filter')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {warehouseSummary.map((wh) => {
              const selected = locationFilter === wh.id;
              return (
                <button
                  key={wh.id}
                  type="button"
                  onClick={() => setLocationFilter(selected ? 'all' : wh.id)}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#081220] border-[#D4AF37] text-white'
                      : 'bg-[var(--surface-bg)] border-[var(--border-subtle)] hover:border-[#064E3B]/50'
                  }`}
                >
                  <div className="text-sm font-bold truncate">{wh.name}</div>
                  <div
                    className={`mt-1.5 text-xs flex flex-wrap items-center gap-x-2 tabular-nums ${
                      selected ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span>
                      {formatNumber(wh.stockedItemCount, lang, 0)} {tr(lang, 'টি আইটেম মজুদ', 'stocked items')}
                    </span>
                    {wh.units.size > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{Array.from(wh.units).slice(0, 4).join(', ')}</span>
                      </>
                    )}
                  </div>
                  {wh.damagedItemCount > 0 && (
                    <div className={`mt-1 text-xs ${selected ? 'text-rose-300' : 'text-rose-600 dark:text-rose-400'}`}>
                      {tr(lang, `${wh.damagedItemCount}টি ক্ষতিগ্রস্ত স্টক`, `${wh.damagedItemCount} damaged entries`)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 7. Analytics Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 erp-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#064E3B] dark:text-emerald-400" />
              {tr(lang, 'মাসিক ক্রয় খরচ ট্রেন্ড', 'Monthly Purchase Trend')}
            </h3>
            <span className="text-xs text-slate-500 font-mono">BDT (৳)</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {tr(lang, 'সর্বশেষ ৬ মাসের মোট ক্রয় তুলনা', 'Last 6 months posted purchase totals')}
          </p>
          {monthlyExpenseChart.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-500">
              {tr(lang, 'এখনও পর্যাপ্ত ক্রয় ডেটা নেই', 'No purchase data yet')}
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyExpenseChart}>
                  <defs>
                    <linearGradient id="smsiDynamicGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={chartColorHex} stopOpacity={0.38} />
                      <stop offset="95%" stopColor={chartColorHex} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={56} />
                  <Tooltip
                    formatter={(val) => `৳ ${Number(val ?? 0).toLocaleString('en-IN')}`}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-bg)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke={chartColorHex}
                    strokeWidth={2.5}
                    fill="url(#smsiDynamicGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 erp-card rounded-2xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            {tr(lang, 'শীর্ষ সাপ্লায়ার খরচ', 'Top Suppliers (BDT)')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {tr(lang, 'সরবরাহকারী-ভিত্তিক মোট ক্রয়', 'Ranked by posted purchase amount')}
          </p>
          {supplierExpenses.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-slate-500">
              {tr(lang, 'এখনও কোনো সাপ্লায়ার ক্রয় এন্ট্রি নেই', 'No supplier expenses yet')}
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={supplierExpenses} layout="vertical" margin={{ left: 10, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => `৳ ${Number(val ?? 0).toLocaleString('en-IN')}`}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-bg)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="amount" fill={barColorHex} radius={[0, 5, 5, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-3 erp-card rounded-2xl p-5 flex flex-col">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
            <Layers className="h-4 w-4 text-[#D4AF37]" />
            {tr(lang, 'ক্যাটাগরি বন্টন', 'Categories')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {tr(lang, 'আইটেম সংখ্যা ও আনুমানিক মূল্য', 'Item count & est. value')}
          </p>
          {categoryGroups.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
              {tr(lang, 'কোনো ক্যাটাগরি নেই', 'No categories yet')}
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto max-h-56 pr-1">
              {categoryGroups.slice(0, 7).map((cat) => (
                <div key={cat.name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {cat.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {formatNumber(cat.count, lang, 0)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#064E3B] dark:bg-[#14B8A6]"
                      style={{ width: `${Math.max(8, (cat.count / maxCategoryCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 8. Bottom Operational Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 erp-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {tr(lang, 'সাম্প্রতিক লেনদেন ইতিহাস', 'Recent Transactions')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(lang, `মোট ${scopedTransactions.length}টি সংরক্ষিত রেকর্ড`, `${scopedTransactions.length} total posted records`)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('reports')}
              className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline whitespace-nowrap cursor-pointer"
            >
              {tr(lang, 'সব রিপোর্ট →', 'All Reports →')}
            </button>
          </div>
          {scopedTransactions.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              {tr(lang, 'কোনো লেনদেন এখনও হয়নি।', 'No transactions recorded yet.')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {scopedTransactions.slice(0, 8).map((t) => (
                <div
                  key={t.id}
                  onClick={() => navigateWithParam('inventory', t.itemId)}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {TX_TYPE_LABELS[t.type][lang]} · {t.itemName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {renderCompanyInline(t.companyId)} · {t.date} · <span className="font-mono">{t.txNumber}</span>
                      {t.vesselName ? ` · ${t.vesselName}` : ''}
                      {t.supplierName ? ` · ${t.supplierName}` : ''}
                      {t.recipientName ? ` · ${t.recipientName}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                      {formatQty(t.qtyScaled, t.unit, lang)}
                    </div>
                    {(t.totalAmountScaled || 0) > 0 && (
                      <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {formatBDT(t.totalAmountScaled, lang)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="erp-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                {tr(lang, 'ফেরতযোগ্য বকেয়া মালামাল', 'Outstanding Returnables')}
              </h3>
              <button
                type="button"
                onClick={() => setDrillDown('returns')}
                className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
              >
                {tr(lang, 'সব দেখুন →', 'View All →')}
              </button>
            </div>
            {outstandingIssues.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(lang, 'কোনো বকেয়া রিটার্ন নেই।', 'No outstanding returnable items.')}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {outstandingIssues.slice(0, 5).map((t) => {
                  const remain = t.qtyScaled - (t.returnedQtyScaled || 0);
                  const isOverdue = Boolean(t.expectedReturnDate && t.expectedReturnDate < today);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => navigateWithParam('return', t.id)}
                      className="w-full text-left flex items-center justify-between gap-3 py-2.5 text-xs hover:text-[#064E3B] dark:hover:text-[#D4AF37] cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{t.itemName}</div>
                        <div className={isOverdue ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                          {renderCompanyInline(t.companyId)} · {t.recipientName || t.vesselName || '—'} ·{' '}
                          {t.expectedReturnDate || tr(lang, 'তারিখ নেই', 'No due date')}
                          {isOverdue ? tr(lang, ' (মেয়াদোত্তীর্ণ)', ' (Overdue)') : ''}
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-semibold shrink-0">
                        {formatQty(remain, t.unit, lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="erp-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Anchor className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                {tr(lang, 'ভেসেল-ভিত্তিক বিতরণ (চালান সংখ্যা)', 'Vessel Distribution (Challans)')}
              </h3>
              <button
                type="button"
                onClick={() => setDrillDown('recipients')}
                className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
              >
                {tr(lang, 'বিস্তারিত →', 'Details →')}
              </button>
            </div>
            {vesselStats.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(lang, 'কোনো ভেসেল ইস্যু ডেটা নেই।', 'No vessel issue records yet.')}
              </p>
            ) : (
              <div className="space-y-2">
                {vesselStats.map((v) => (
                  <div key={v.name} className="flex items-center justify-between text-xs py-1">
                    <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                      {v.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#0F766E] dark:text-teal-400">
                      {formatNumber(v.count, lang, 0)} {tr(lang, 'চালান', 'challans')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="erp-card rounded-2xl p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {tr(lang, 'দ্রুত ব্যবস্থাপনা শর্টকাট', 'Quick Management Actions')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActiveRoute('quick_entry')}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-left text-xs font-medium hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
              >
                <Scale className="h-4 w-4 text-[#0F766E] shrink-0" />
                <span className="truncate">{tr(lang, 'সহজ ক্রয় ও ইস্যু', 'Simple Buy / Issue')}</span>
              </button>
              {canPerform(profile?.role, 'admin') && (
                <button
                  type="button"
                  onClick={() => setActiveRoute('users')}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-left text-xs font-medium hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                >
                  <Users className="h-4 w-4 text-[#D4AF37] shrink-0" />
                  <span className="truncate">{tr(lang, 'অ্যাডমিন ও ইউজার', 'Admins & Users')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveRoute('verification')}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-left text-xs font-medium hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-[#064E3B] dark:text-emerald-400 shrink-0" />
                <span className="truncate">{tr(lang, 'ফিজিক্যাল স্টক চেক', 'Stock Audit')}</span>
              </button>
              {canPerform(profile?.role, 'admin') && (
                <button
                  type="button"
                  onClick={() => setActiveRoute('backup')}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2.5 text-left text-xs font-medium hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                >
                  <Boxes className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">{tr(lang, 'ব্যাকআপ ও এক্সপোর্ট', 'Backup & Excel')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Item Full Stock Detail Modal */}
      {selectedItem && (() => {
        const agg = itemStockMap.get(selectedItem.id) || {
          usable: 0,
          damaged: 0,
          outstanding: 0,
          companies: new Set<string>(),
          locations: [],
        };
        const rateInfo = latestRateMap.get(selectedItem.id);
        const estValueScaled = rateInfo
          ? scaleMoney(unscaleQty(Math.max(0, agg.usable)) * unscaleMoney(rateInfo.rateScaled))
          : 0;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
            onClick={() => setSelectedItem(null)}
          >
            <div
              className="erp-modal w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl animate-erp-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sticky top-0 z-10 bg-[var(--surface-bg)] px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#0F766E] dark:text-teal-400">
                    {selectedItem.sku} · {selectedItem.baseUnitCode}
                    {selectedItem.categoryName ? ` · ${selectedItem.categoryName}` : ''}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                    {selectedItem.nameBn || selectedItem.name}
                  </h3>
                  {selectedItem.nameBn && selectedItem.name !== selectedItem.nameBn && (
                    <p className="text-xs text-slate-500">{selectedItem.name}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="p-2 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                    <div className="text-[11px] text-slate-500">{tr(lang, 'ব্যবহারযোগ্য', 'Usable')}</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#064E3B] dark:text-emerald-400">
                      {formatQty(agg.usable, selectedItem.baseUnitCode, lang)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                    <div className="text-[11px] text-slate-500">{tr(lang, 'ফেরত পাওনা', 'Outstanding')}</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {formatQty(agg.outstanding, selectedItem.baseUnitCode, lang)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                    <div className="text-[11px] text-slate-500">{tr(lang, 'ক্ষতিগ্রস্ত', 'Damaged')}</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {formatQty(agg.damaged, selectedItem.baseUnitCode, lang)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-muted)]/60 p-3.5">
                    <div className="text-[11px] text-slate-500">{tr(lang, 'আনুমানিক মূল্য', 'Est. Value')}</div>
                    <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white truncate">
                      {rateInfo ? formatBDT(estValueScaled, lang) : '—'}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-2">
                    {tr(lang, 'কোম্পানি ও গুদাম-ভিত্তিক স্টক বিবরণ', 'Company & Store Breakdown')}
                  </h4>
                  {agg.locations.length === 0 ? (
                    <p className="text-xs text-slate-500">{tr(lang, 'কোনো গুদামে স্টক নেই।', 'No warehouse stock yet.')}</p>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                      {agg.locations.map((loc, idx) => (
                        <div key={`${loc.locationId}-${loc.companyId}-${idx}`} className="px-4 py-2.5 flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {loc.locationName}{' '}
                            <span className="text-slate-400">·</span>{' '}
                            {renderCompanyInline(loc.companyId)}
                          </span>
                          <div className="flex items-center gap-3 font-mono tabular-nums">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {formatQty(loc.usable, selectedItem.baseUnitCode, lang)}
                            </span>
                            {loc.damaged > 0 && (
                              <span className="text-rose-600 dark:text-rose-400">
                                ({tr(lang, 'নষ্ট:', 'Dmg:')} {formatQty(loc.damaged, selectedItem.baseUnitCode, lang)})
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-2">
                    {tr(lang, 'সাম্প্রতিক লেনদেন (এই আইটেম)', 'Recent Item Activity')}
                  </h4>
                  {selectedItemTx.length === 0 ? (
                    <p className="text-xs text-slate-500">{tr(lang, 'কোনো লেনদেন রেকর্ড নেই।', 'No transactions yet.')}</p>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                      {selectedItemTx.map((t) => (
                        <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {TX_TYPE_LABELS[t.type][lang]} · {t.date} · {renderCompanyInline(t.companyId)}
                            </div>
                            <div className="text-slate-500 truncate">
                              {t.supplierName || t.recipientName || t.vesselName || t.destLocationName || t.sourceLocationName || t.txNumber}
                            </div>
                          </div>
                          <span className="font-mono tabular-nums font-bold shrink-0">
                            {formatQty(t.qtyScaled, t.unit, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  {canPerform(profile?.role, 'staff') && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedItem(null);
                          setActiveRoute('purchase');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043B2D] cursor-pointer"
                      >
                        {tr(lang, '+ ক্রয় করুন', '+ Purchase')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedItem(null);
                          setActiveRoute('issue');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#081220] text-xs font-bold hover:bg-[#c59f2a] cursor-pointer"
                      >
                        {tr(lang, '+ ইস্যু করুন', '+ Issue')}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedItem.id;
                      setSelectedItem(null);
                      navigateWithParam('inventory', id);
                    }}
                    className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] text-xs font-semibold hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    {tr(lang, 'সম্পূর্ণ লেজার →', 'Full Ledger →')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Whole-App Headline Drill-Down Modal */}
      {drillDown && (
        <DashboardDrillDownModal
          kind={drillDown}
          balances={scopedBalances}
          transactions={scopedTransactions}
          activeItems={activeItems}
          unitGroups={unitGroups}
          latestRateMap={latestRateMap}
          onClose={() => setDrillDown(null)}
          onNavigate={setActiveRoute}
          onNavigateWithParam={navigateWithParam}
          onPrintChallan={(challanNo, txs) => setPrintChallan({ challanNo, txs })}
        />
      )}

      {/* Simple 4-Step Usage Guide Modal */}
      {showGuide && (
        <DashboardGuideModal
          onClose={() => setShowGuide(false)}
          onNavigate={setActiveRoute}
        />
      )}

      {/* Print Challan Modal opened directly from Dashboard drill-down */}
      {printChallan && (
        <PrintChallanModal
          challanNo={printChallan.challanNo}
          transactions={printChallan.txs}
          onClose={() => setPrintChallan(null)}
        />
      )}
    </div>
  );
};
