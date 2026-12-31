import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Search, Download, Plus, SlidersHorizontal, ArrowUpDown, RotateCcw, Pencil, Trash2, X } from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, InventoryTransaction, MasterType, TxStatus, TxType } from '../types/erp';
import { canPerform, tr, TX_STATUS_LABELS, TX_TYPE_LABELS } from '../i18n/translations';
import {
  formatBDT,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  makeSafeId,
  normalizeCompanyId,
} from '../utils/units';
import {
  deleteTransactionPermanently,
  postOpeningStock,
  reversePostedTransaction,
} from '../services/inventoryEngine';
import { exportRowsToXLSX, mapTransactionRowsForExport } from '../services/exportService';
import { CompanyPicker } from '../components/CompanyPicker';
import { EditTransactionModal } from '../components/EditTransactionModal';

const ALL_COLS = [
  'date',
  'company',
  'txNumber',
  'type',
  'item',
  'qty',
  'amount',
  'location',
  'party',
  'status',
  'creator',
  'remarks',
] as const;

export const InventoryLedgerView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    entryDefaultCompany,
    items,
    masterData,
    stockBalances,
    transactions,
    units,
    routeParam,
    showToast,
  } = useERP();
  const isAdmin = canPerform(profile?.role, 'admin');
  const isStaff = canPerform(profile?.role, 'staff');

  const [tab, setTab] = useState<'control' | 'ledger'>(routeParam ? 'ledger' : 'control');
  const [search, setSearch] = useState('');
  const [filterItem, setFilterItem] = useState(routeParam || '');
  const [filterType, setFilterType] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [filterVessel, setFilterVessel] = useState('');
  const [filterGhat, setFilterGhat] = useState('');
  const [filterSupplier, setFilterSupplier] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortDesc, setSortDesc] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [showColPicker, setShowColPicker] = useState(false);
  const [visibleCols, setVisibleCols] = useState<string[]>([...ALL_COLS]);

  // Opening Stock modal
  const [openModal, setOpenModal] = useState(false);
  const [opCompanyId, setOpCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [opItemId, setOpItemId] = useState('');
  const [opLocId, setOpLocId] = useState('wh_main');
  const [opQty, setOpQty] = useState('');
  const [opVal, setOpVal] = useState('');
  const [opDate, setOpDate] = useState(getDhakaNow().date);
  const [opNotes, setOpNotes] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setOpCompanyId(activeCompany);
    }
  }, [activeCompany]);

  // Correction / Reversal modal
  const [corrTx, setCorrTx] = useState<InventoryTransaction | null>(null);
  const [corrReason, setCorrReason] = useState('');
  // Edit / Company Reassignment modal (Admin)
  const [editTx, setEditTx] = useState<InventoryTransaction | null>(null);
  // Permanent Delete modal (Admin)
  const [deleteTx, setDeleteTx] = useState<InventoryTransaction | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const warehouses = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive),
    [masterData]
  );
  const vesselNames = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.vesselName).filter(Boolean) as string[])),
    [transactions]
  );
  const ghatNames = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.ghatName).filter(Boolean) as string[])),
    [transactions]
  );
  const supplierNames = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.supplierName).filter(Boolean) as string[])),
    [transactions]
  );

  const filteredBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockBalances.filter((b) => {
      if (activeCompany !== 'all' && normalizeCompanyId(b.companyId) !== activeCompany) return false;
      if (filterItem && b.itemId !== filterItem) return false;
      if (filterUnit && b.unit !== filterUnit) return false;
      if (!q) return true;
      return (
        b.itemName.toLowerCase().includes(q) ||
        (b.itemCode || '').toLowerCase().includes(q) ||
        b.locationName.toLowerCase().includes(q)
      );
    });
  }, [stockBalances, activeCompany, search, filterItem, filterUnit]);

  const filteredTxs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const res = transactions.filter((t) => {
      if (activeCompany !== 'all' && normalizeCompanyId(t.companyId) !== activeCompany) return false;
      if (filterItem && t.itemId !== filterItem) return false;
      if (filterType && t.type !== filterType) return false;
      if (filterUnit && t.unit !== filterUnit) return false;
      if (filterVessel && t.vesselName !== filterVessel) return false;
      if (filterGhat && t.ghatName !== filterGhat) return false;
      if (filterSupplier && t.supplierName !== filterSupplier) return false;
      if (filterStatus && t.status !== filterStatus) return false;
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (!q) return true;
      return (
        t.itemName.toLowerCase().includes(q) ||
        t.txNumber.toLowerCase().includes(q) ||
        (t.challanNo || '').toLowerCase().includes(q) ||
        (t.invoiceNo || '').toLowerCase().includes(q) ||
        (t.supplierName || '').toLowerCase().includes(q) ||
        (t.recipientName || '').toLowerCase().includes(q) ||
        (t.vesselName || '').toLowerCase().includes(q) ||
        (t.ghatName || '').toLowerCase().includes(q)
      );
    });
    res.sort((a, b) => (sortDesc ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)));
    return res;
  }, [transactions, activeCompany, search, filterItem, filterType, filterUnit, filterVessel, filterGhat, filterSupplier, filterStatus, dateFrom, dateTo, sortDesc]);

  const totalPages = Math.max(1, Math.ceil(filteredTxs.length / pageSize));
  const pagedTxs = filteredTxs.slice((page - 1) * pageSize, page * pageSize);

  const handleOpeningSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    const item = items.find((i) => i.id === opItemId);
    if (!item) return;
    const loc = warehouses.find((w) => w.id === opLocId);
    setBusy(true);
    try {
      await postOpeningStock({
        user: profile,
        txId: makeSafeId('opn'),
        companyId: opCompanyId,
        date: opDate,
        time: getDhakaNow().time,
        item,
        qty: Number(opQty),
        enteredUnit: item.baseUnitCode,
        locationId: opLocId,
        locationName: loc?.name || opLocId,
        openingValue: Number(opVal) || 0,
        notes: opNotes.trim(),
      });
      setOpenModal(false);
      setOpQty('');
      setOpVal('');
      setOpNotes('');
      showToast('success', tr(lang, 'ওপেনিং স্টক সফলভাবে যুক্ত হয়েছে।', 'Opening stock posted successfully.'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !corrTx || !corrReason.trim()) return;
    setBusy(true);
    try {
      if (isAdmin) {
        await reversePostedTransaction({ user: profile, txRecord: corrTx, reason: corrReason.trim() });
        showToast('success', tr(lang, 'লেনদেনটি রিভার্স করা হয়েছে ও অডিট লগে সংরক্ষিত।', 'Transaction reversed with audit log.'));
      } else {
        const reqId = makeSafeId('creq');
        await setDoc(doc(db, 'correctionRequests', reqId), {
          txId: corrTx.id,
          txNumber: corrTx.txNumber,
          reason: corrReason.trim().slice(0, 600),
          status: 'pending',
          requestedBy: profile.uid,
          requestedByName: profile.fullName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('success', tr(lang, 'সংশোধন আবেদন অ্যাডমিনের কাছে পাঠানো হয়েছে।', 'Correction request sent for Admin review.'));
      }
      setCorrTx(null);
      setCorrReason('');
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin || !deleteTx) return;
    setBusy(true);
    try {
      await deleteTransactionPermanently({
        user: profile,
        txRecord: deleteTx,
        reason: deleteReason.trim(),
      });
      showToast(
        'success',
        tr(
          lang,
          'ভুল লেনদেনটি স্থায়ীভাবে ডিলিট করা হয়েছে ও স্টক ব্যালেন্স সমন্বয় হয়েছে।',
          'Entry permanently deleted and stock balance updated.'
        )
      );
      setDeleteTx(null);
      setDeleteReason('');
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const toggleCol = (col: string) => {
    setVisibleCols((prev) => (prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]));
  };

  return (
    <div className="space-y-5">
      {/* Top Switcher & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('control')}
            className={`px-4 py-2 rounded-md cursor-pointer ${tab === 'control' ? 'bg-white dark:bg-[#0E1B2E] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}
          >
            {tr(lang, 'স্টক কন্ট্রোল ব্যালেন্স', 'Stock Control')}
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-4 py-2 rounded-md cursor-pointer ${tab === 'ledger' ? 'bg-white dark:bg-[#0E1B2E] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'}`}
          >
            {tr(lang, 'অ্যাডভান্সড লেজার (Excel স্টাইল)', 'Advanced Ledger')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setOpenModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#064E3B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {tr(lang, 'ওপেনিং স্টক', 'Opening Stock')}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              exportRowsToXLSX(
                'Ledger',
                mapTransactionRowsForExport(filteredTxs),
                `SMSI_Ledger_${getDhakaNow().date}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1B2E] px-3.5 py-2 text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            XLSX
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="col-span-2 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder={tr(lang, 'আইটেম, চালান, ভেসেল বা সাপ্লায়ার খুঁজুন...', 'Global search...')}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-transparent text-xs"
          />
        </div>
        <select value={filterItem} onChange={(e) => { setFilterItem(e.target.value); setPage(1); }} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
          <option value="">{tr(lang, 'সকল আইটেম', 'All Items')}</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.nameBn || i.name}</option>)}
        </select>
        <select value={filterUnit} onChange={(e) => { setFilterUnit(e.target.value); setPage(1); }} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
          <option value="">{tr(lang, 'সকল ইউনিট', 'All Units')}</option>
          {units.map((u) => <option key={u.code} value={u.code}>{u.code}</option>)}
        </select>
        {tab === 'ledger' && (
          <>
            <select value={filterType} onChange={(e) => { setFilterType(e.target.value); setPage(1); }} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
              <option value="">{tr(lang, 'সকল ধরন', 'All Types')}</option>
              {Object.values(TxType).map((t) => <option key={t} value={t}>{TX_TYPE_LABELS[t][lang]}</option>)}
            </select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
              <option value="">{tr(lang, 'সকল স্ট্যাটাস', 'All Status')}</option>
              {Object.values(TxStatus).map((s) => <option key={s} value={s}>{TX_STATUS_LABELS[s][lang]}</option>)}
            </select>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-2 text-xs" />
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-2 text-xs" />
            <select value={filterVessel} onChange={(e) => setFilterVessel(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
              <option value="">{tr(lang, 'সকল ভেসেল', 'All Vessels')}</option>
              {vesselNames.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <select value={filterGhat} onChange={(e) => setFilterGhat(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
              <option value="">{tr(lang, 'সকল ঘাট', 'All Ghats')}</option>
              {ghatNames.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select value={filterSupplier} onChange={(e) => setFilterSupplier(e.target.value)} className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-xs">
              <option value="">{tr(lang, 'সকল সাপ্লায়ার', 'All Suppliers')}</option>
              {supplierNames.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button
              type="button"
              onClick={() => setShowColPicker(!showColPicker)}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-2 text-xs cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {tr(lang, 'কলাম', 'Columns')}
            </button>
          </>
        )}
      </div>

      {showColPicker && tab === 'ledger' && (
        <div className="flex flex-wrap gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 text-xs">
          {ALL_COLS.map((c) => (
            <label key={c} className="inline-flex items-center gap-1.5 cursor-pointer capitalize">
              <input type="checkbox" checked={visibleCols.includes(c)} onChange={() => toggleCol(c)} />
              {c}
            </label>
          ))}
        </div>
      )}

      {/* Stock Control Matrix */}
      {tab === 'control' && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500">
                <tr>
                  <th className="px-3 py-3 text-left font-medium">{tr(lang, 'আইটেম / গুদাম', 'Item / Store')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ওপেনিং', 'Open')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ক্রয়', 'Purch')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ইস্যু', 'Issue')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'রিটার্ন (ভালো)', 'Ret+')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ট্রা. ইন', 'Trf In')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ট্রা. আউট', 'Trf Out')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'ক্ষতি/হারানো', 'Dmg/Lost')}</th>
                  <th className="px-2 py-3 text-right font-medium">{tr(lang, 'সমন্বয়', 'Adj')}</th>
                  <th className="px-3 py-3 text-right font-bold text-slate-900 dark:text-white">{tr(lang, 'ব্যবহারযোগ্য', 'Usable')}</th>
                  <th className="px-3 py-3 text-right font-medium">{tr(lang, 'ফেরত পাওনা', 'Outst.')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredBalances.length === 0 ? (
                  <tr><td colSpan={11} className="p-8 text-center text-slate-500">{tr(lang, 'কোনো স্টক ব্যালেন্স পাওয়া যায়নি।', 'No stock balances yet.')}</td></tr>
                ) : (
                  filteredBalances.map((b) => {
                    const co = getCompanyMeta(b.companyId);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{b.itemName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            <span className={`font-sans font-semibold ${co.textClass}`}>
                              {lang === 'bn' ? co.shortNameBn : co.shortName}
                            </span>
                            {' · '}
                            {b.locationName} · {b.unit}
                          </div>
                        </td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums">{formatQty(b.openingScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums text-[#064E3B] dark:text-emerald-400">{formatQty(b.purchasedScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatQty(b.issuedScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums">{formatQty(b.returnedGoodScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums">{formatQty(b.transferInScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums">{formatQty(b.transferOutScaled, '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums text-rose-600">{formatQty((b.damagedScaled || 0) + (b.lostScaled || 0), '', lang).trim()}</td>
                      <td className="px-2 py-3 text-right font-mono tabular-nums">{formatQty(b.adjustmentScaled, '', lang).trim()}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-[#064E3B] dark:text-[#D4AF37]">
                        {formatQty(b.usableScaled, b.unit, lang)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {b.outstandingReturnableScaled > 0 ? formatQty(b.outstandingReturnableScaled, b.unit, lang) : '—'}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Advanced Ledger Table */}
      {tab === 'ledger' && (
        <div className="space-y-3">
          {isAdmin && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/50 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                {tr(
                  lang,
                  'যেকোনো সারির পেন্সিল (এডিট / কোম্পানি), ঘূর্ণন (রিভার্স) অথবা লাল ডিলিট (ট্র্যাশ) বাটন দিয়ে ভুল এন্ট্রি ঠিক বা স্থায়ীভাবে মুছে ফেলুন।',
                  'Use Edit/Company (pencil), Reverse, or Delete (trash) on any row to fix, move between companies, or permanently delete a wrong entry.'
                )}
              </span>
            </div>
          )}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500">
                <tr>
                  {visibleCols.includes('date') && (
                    <th className="px-3 py-3 text-left font-medium">
                      <button type="button" onClick={() => setSortDesc(!sortDesc)} className="inline-flex items-center gap-1 cursor-pointer">
                        {tr(lang, 'তারিখ', 'Date')} <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.includes('company') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>}
                  {visibleCols.includes('txNumber') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'নম্বর', 'Tx No')}</th>}
                  {visibleCols.includes('type') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'ধরন', 'Type')}</th>}
                  {visibleCols.includes('item') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>}
                  {visibleCols.includes('qty') && <th className="px-3 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>}
                  {visibleCols.includes('amount') && <th className="px-3 py-3 text-right font-medium">{tr(lang, 'মোট (৳)', 'Amount')}</th>}
                  {visibleCols.includes('location') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'গুদাম', 'Store')}</th>}
                  {visibleCols.includes('party') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'ভেসেল/ঘাট/সাপ্লায়ার', 'Party / Vessel')}</th>}
                  {visibleCols.includes('status') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'অবস্থা', 'Status')}</th>}
                  {visibleCols.includes('creator') && <th className="px-3 py-3 text-left font-medium">{tr(lang, 'এন্ট্রিকারী', 'By')}</th>}
                  {isStaff && (
                    <th className="sticky right-0 bg-slate-50 dark:bg-slate-900 px-3 py-3 text-right font-semibold shadow-[-4px_0_6px_-4px_rgba(0,0,0,0.12)]">
                      {tr(lang, 'সংশোধন / ডিলিট', 'Actions')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {pagedTxs.length === 0 ? (
                  <tr><td colSpan={12} className="p-8 text-center text-slate-500">{tr(lang, 'কোনো লেনদেন পাওয়া যায়নি।', 'No matching transactions.')}</td></tr>
                ) : (
                  pagedTxs.map((t) => {
                    const co = getCompanyMeta(t.companyId);
                    return (
                      <tr key={t.id} className={t.status === TxStatus.REVERSED ? 'opacity-50 line-through' : ''}>
                        {visibleCols.includes('date') && <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{t.date}</td>}
                        {visibleCols.includes('company') && (
                          <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${co.textClass}`}>
                            {lang === 'bn' ? co.shortNameBn : co.shortName}
                          </td>
                        )}
                        {visibleCols.includes('txNumber') && <td className="px-3 py-2.5 font-mono whitespace-nowrap">{t.txNumber}</td>}
                        {visibleCols.includes('type') && <td className="px-3 py-2.5 font-medium whitespace-nowrap">{TX_TYPE_LABELS[t.type][lang]}</td>}
                        {visibleCols.includes('item') && <td className="px-3 py-2.5 font-medium">{t.itemName}</td>}
                        {visibleCols.includes('qty') && <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">{formatQty(t.qtyScaled, t.unit, lang)}</td>}
                        {visibleCols.includes('amount') && <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{t.totalAmountScaled ? formatBDT(t.totalAmountScaled, lang) : '—'}</td>}
                        {visibleCols.includes('location') && <td className="px-3 py-2.5">{t.destLocationName || t.sourceLocationName || '—'}</td>}
                        {visibleCols.includes('party') && <td className="px-3 py-2.5">{[t.vesselName, t.ghatName, t.supplierName, t.recipientName].filter(Boolean).join(' · ') || '—'}</td>}
                        {visibleCols.includes('status') && <td className="px-3 py-2.5">{TX_STATUS_LABELS[t.status][lang]}</td>}
                        {visibleCols.includes('creator') && <td className="px-3 py-2.5">{t.createdByName || '—'}</td>}
                        {isStaff && (
                          <td className="sticky right-0 bg-[var(--surface-bg)] px-3 py-2.5 text-right whitespace-nowrap shadow-[-4px_0_6px_-4px_rgba(0,0,0,0.08)]">
                            <div className="inline-flex items-center gap-1">
                              {isAdmin && t.status !== TxStatus.REVERSED && (
                                <button
                                  type="button"
                                  onClick={() => setEditTx(t)}
                                  title={tr(lang, 'এডিট / কোম্পানি বদলান', 'Edit / Change Company')}
                                  className="p-1.5 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30 rounded cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {t.status === TxStatus.POSTED && t.type !== TxType.REVERSAL && t.type !== TxType.TRANSFER && (
                                <button
                                  type="button"
                                  onClick={() => setCorrTx(t)}
                                  title={isAdmin ? tr(lang, 'রিভার্স / বাতিল করুন', 'Reverse / Cancel') : tr(lang, 'সংশোধন আবেদন', 'Request Correction')}
                                  className="p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded cursor-pointer"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTx(t);
                                    setDeleteReason('');
                                  }}
                                  title={tr(lang, 'স্থায়ীভাবে ডিলিট করুন', 'Delete Permanently')}
                                  className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-slate-500">
            <span>{tr(lang, `মোট ${filteredTxs.length} টি রেকর্ড`, `Total ${filteredTxs.length} records`)}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] disabled:opacity-40 cursor-pointer">
                {tr(lang, 'পূর্ববর্তী', 'Prev')}
              </button>
              <span className="font-mono">{page}/{totalPages}</span>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="px-2.5 py-1 rounded border border-[var(--border-subtle)] disabled:opacity-40 cursor-pointer">
                {tr(lang, 'পরবর্তী', 'Next')}
              </button>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Opening Stock Modal */}
      {openModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => void handleOpeningSubmit(e)} className="w-full max-w-md rounded-xl bg-white dark:bg-[#0E1B2E] border border-slate-200 dark:border-slate-800 p-6 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <h3 className="text-base font-bold">{tr(lang, 'ওপেনিং স্টক এন্ট্রি', 'Opening Stock Entry')}</h3>
              <button type="button" onClick={() => setOpenModal(false)} className="p-1 cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <CompanyPicker
              value={opCompanyId}
              onChange={setOpCompanyId}
              lang={lang}
              compact
              labelBn="কোন কোম্পানির ওপেনিং স্টক? *"
              labelEn="Company *"
            />
            <input type="date" required value={opDate} onChange={(e) => setOpDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <select required value={opItemId} onChange={(e) => setOpItemId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
              <option value="">{tr(lang, 'আইটেম বেছে নিন', 'Select item')}</option>
              {items.filter((i) => i.isActive).map((i) => <option key={i.id} value={i.id}>{i.nameBn || i.name} [{i.baseUnitCode}]</option>)}
            </select>
            <select required value={opLocId} onChange={(e) => setOpLocId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.nameBn || w.name}</option>)}
            </select>
            <input type="number" step="any" min="0.0001" required value={opQty} onChange={(e) => setOpQty(e.target.value)} placeholder={tr(lang, 'পরিমাণ *', 'Quantity *')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums" />
            <input type="number" step="any" min="0" value={opVal} onChange={(e) => setOpVal(e.target.value)} placeholder={tr(lang, 'ওপেনিং মূল্য BDT (ঐচ্ছিক)', 'Opening Value BDT (optional)')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums" />
            <input value={opNotes} onChange={(e) => setOpNotes(e.target.value)} placeholder={tr(lang, 'মন্তব্য', 'Remarks')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-[#064E3B] py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-50">
              {tr(lang, 'ওপেনিং স্টক সেভ করুন', 'Post Opening Stock')}
            </button>
          </form>
        </div>
      )}

      {/* Controlled Correction / Reversal Modal */}
      {corrTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => void handleCorrectionSubmit(e)} className="w-full max-w-md rounded-xl bg-white dark:bg-[#0E1B2E] border border-slate-200 dark:border-slate-800 p-6 space-y-3.5">
            <h3 className="text-base font-bold">
              {isAdmin ? tr(lang, 'লেনদেন রিভার্স / সংশোধন', 'Reverse Transaction') : tr(lang, 'সংশোধন আবেদন পাঠান', 'Submit Correction Request')}
            </h3>
            <p className="text-xs text-slate-500">
              {corrTx.txNumber} · {corrTx.itemName} · {formatQty(corrTx.qtyScaled, corrTx.unit, lang)}
            </p>
            <textarea required rows={3} value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder={tr(lang, 'সংশোধনের সুস্পষ্ট কারণ লিখুন...', 'Enter reason for reversal/correction...')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrTx(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs cursor-pointer">{tr(lang, 'বাতিল', 'Cancel')}</button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer">
                {isAdmin ? tr(lang, 'রিভার্স করুন', 'Reverse Now') : tr(lang, 'আবেদন পাঠান', 'Send Request')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Edit / Company Reassignment Modal */}
      {editTx && profile && (
        <EditTransactionModal
          txRecord={editTx}
          user={profile}
          onClose={() => setEditTx(null)}
          onRequestDelete={() => {
            setDeleteTx(editTx);
            setDeleteReason('');
          }}
        />
      )}

      {/* Admin Permanent Delete Confirmation Modal */}
      {deleteTx && profile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setDeleteTx(null)}
        >
          <form
            onSubmit={(e) => void handleDeleteSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="erp-modal w-full max-w-md rounded-2xl p-6 space-y-4 animate-erp-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-rose-700 dark:text-rose-400">
                  {tr(lang, 'ভুল এন্ট্রি স্থায়ীভাবে ডিলিট করুন', 'Permanently Delete Entry')}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  <span className="font-mono">{deleteTx.txNumber}</span> · {TX_TYPE_LABELS[deleteTx.type][lang]} ·{' '}
                  {getCompanyMeta(deleteTx.companyId).shortNameBn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTx(null)}
                className="p-1 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 p-3.5 text-xs space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">
                {deleteTx.itemName} — {formatQty(deleteTx.qtyScaled, deleteTx.unit, lang)}
              </div>
              <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                {deleteTx.status === TxStatus.REVERSED
                  ? tr(
                      lang,
                      'এই এন্ট্রিটি আগেই রিভার্স করা আছে — এটি শুধু তালিকা থেকে মুছে যাবে, স্টক ব্যালেন্সে আর পরিবর্তন হবে না।',
                      'This entry is already reversed — it will be removed without adjusting stock balances again.'
                    )
                  : tr(
                      lang,
                      'ডিলিট করলে এই এন্ট্রিটি স্থায়ীভাবে মুছে যাবে এবং সংশ্লিষ্ট স্টক ব্যালেন্স স্বয়ংক্রিয়ভাবে আগের অবস্থায় ফিরে যাবে। (অডিট লগে রেকর্ড থাকবে।)',
                      'Deleting removes this entry permanently and automatically rolls back its stock balance impact (recorded in Audit Log).'
                    )}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {tr(lang, 'ডিলিটের কারণ (ঐচ্ছিক)', 'Reason for delete (optional)')}
              </label>
              <input
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder={tr(lang, 'যেমন: ডাবল এন্ট্রি হয়ে গিয়েছিল', 'e.g., Duplicate or wrong entry')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTx(null)}
                className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] text-xs cursor-pointer"
              >
                {tr(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? tr(lang, 'ডিলিট হচ্ছে...', 'Deleting...')
                  : tr(lang, 'হ্যাঁ, স্থায়ীভাবে ডিলিট করুন', 'Yes, Delete Permanently')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
