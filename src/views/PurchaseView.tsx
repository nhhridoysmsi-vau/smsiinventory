import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Save, ShoppingCart } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, MasterType, TxType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  formatBDT,
  formatBDTPlain,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  isValidSafeUrl,
  makeSafeId,
  normalizeCompanyId,
  resolveLocationId,
  validateUnitDecimal,
} from '../utils/units';
import { postPurchaseBatch } from '../services/inventoryEngine';
import { saveOfflineDraft } from '../services/offlineStore';
import { getFriendlyBnError } from '../lib/firebase';
import { useOnlineStatus } from '../hooks/usePWA';
import { CompanyPicker } from '../components/CompanyPicker';

interface LineState {
  itemId: string;
  enteredUnit: string;
  qty: string;
  unitPrice: string;
}

export const PurchaseView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    entryDefaultCompany,
    items,
    units,
    masterData,
    transactions,
    stickyPrefs,
    stockBalances,
    updateStickyPrefs,
    showToast,
    refreshOfflineDrafts,
    setHasUnsavedForm,
  } = useERP();
  const isOnline = useOnlineStatus();
  const canPost = canPerform(profile?.role, 'staff');

  const warehouses = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive),
    [masterData]
  );
  const knownLocations = useMemo(() => {
    const map = new Map<string, { id: string; name: string; nameBn?: string }>();
    for (const w of warehouses) {
      map.set(w.id, { id: w.id, name: w.name, nameBn: w.nameBn });
    }
    for (const b of stockBalances) {
      if (b.locationId && !map.has(b.locationId)) {
        map.set(b.locationId, { id: b.locationId, name: b.locationName || b.locationId });
      }
    }
    if (map.size === 0) {
      map.set('wh_main', { id: 'wh_main', name: 'Main Store', nameBn: 'প্রধান গুদাম' });
    }
    return Array.from(map.values());
  }, [warehouses, stockBalances]);

  const suppliers = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.SUPPLIER || m.type === MasterType.SHOP) && m.isActive),
    [masterData]
  );
  const supplierOptions = useMemo(() => {
    const s = new Set<string>(suppliers.map((x) => x.name));
    for (const t of transactions) if (t.supplierName) s.add(t.supplierName);
    return Array.from(s).slice(0, 50);
  }, [suppliers, transactions]);
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);

  const defaultLoc = knownLocations.find((l) => l.id === stickyPrefs.lastLocationId) || knownLocations[0];
  const now = getDhakaNow();
  const [txGroupId, setTxGroupId] = useState(() => makeSafeId('pur'));
  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [supplierName, setSupplierName] = useState(stickyPrefs.lastSupplierName || '');
  const [locationText, setLocationText] = useState(defaultLoc?.nameBn || defaultLoc?.name || 'প্রধান গুদাম');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial' | 'due'>('paid');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineState[]>([
    { itemId: '', enteredUnit: 'PCS', qty: '', unitPrice: '' },
  ]);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  const totalAmount = useMemo(() => {
    return lines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);
  }, [lines]);

  const purchaseHistory = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === TxType.PURCHASE &&
            (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
        )
        .slice(0, 50),
    [transactions, activeCompany]
  );

  const handleSelectItem = (idx: number, itemId: string) => {
    const it = activeItems.find((i) => i.id === itemId);
    const next = [...lines];
    next[idx] = {
      ...next[idx],
      itemId,
      enteredUnit: it?.baseUnitCode || 'PCS',
    };
    setLines(next);
    setHasUnsavedForm(true);
  };

  const handleSaveDraft = async () => {
    if (!profile) return;
    await saveOfflineDraft({
      id: txGroupId,
      userId: profile.uid,
      kind: 'purchase',
      summary: `ক্রয় ড্রাফট: ${supplierName || 'সাপ্লায়ার'} (${lines.length} আইটেম · ${formatBDTPlain(totalAmount, lang)})`,
      payload: { date, time, invoiceNo, supplierName, locationText, paymentStatus, paymentMethod, notes, lines },
      status: 'draft',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await refreshOfflineDrafts();
    showToast('info', tr(lang, 'অফলাইন ড্রাফটে সংরক্ষিত হয়েছে (স্টক পরিবর্তন হয়নি)।', 'Saved to offline draft (stock unchanged).'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost) return;

    const validLines = lines.filter((l) => l.itemId && Number(l.qty) > 0);
    if (validLines.length === 0) {
      showToast('error', tr(lang, 'অন্তত একটি আইটেম ও সঠিক পরিমাণ দিন।', 'Add at least one item with valid quantity.'));
      return;
    }

    if (attachmentUrl.trim() && !isValidSafeUrl(attachmentUrl.trim())) {
      showToast('error', tr(lang, 'সঠিক https:// ইনভয়েস লিংক দিন।', 'Enter a valid https:// invoice URL.'));
      return;
    }

    const mappedLines = [];
    for (const l of validLines) {
      const it = activeItems.find((i) => i.id === l.itemId);
      if (!it) continue;
      const qtyNum = Number(l.qty);
      if (!validateUnitDecimal(qtyNum, l.enteredUnit, units)) {
        showToast(
          'error',
          tr(
            lang,
            `${it.name} (${l.enteredUnit}) এর জন্য পূর্ণসংখ্যা পরিমাণ দিতে হবে।`,
            `${it.name} (${l.enteredUnit}) requires a whole number quantity.`
          )
        );
        return;
      }
      mappedLines.push({
        item: it,
        qty: qtyNum,
        enteredUnit: l.enteredUnit,
        unitPrice: Math.max(0, Number(l.unitPrice) || 0),
      });
    }

    const typedLocationName = locationText.trim() || tr(lang, 'প্রধান গুদাম', 'Main Store');
    const resolvedLocationId = resolveLocationId(typedLocationName, knownLocations);
    const sup = suppliers.find((s) => s.name === supplierName);

    if (!isOnline) {
      await handleSaveDraft();
      return;
    }

    setBusy(true);
    try {
      await postPurchaseBatch({
        user: profile,
        txGroupId,
        companyId,
        date,
        time,
        invoiceNo: invoiceNo.trim(),
        supplierId: sup?.id,
        supplierName: supplierName.trim() || tr(lang, 'সাধারণ সরবরাহকারী', 'General Supplier'),
        locationId: resolvedLocationId,
        locationName: typedLocationName,
        paymentStatus,
        paymentMethod,
        attachmentUrl: attachmentUrl.trim(),
        notes: notes.trim(),
        lines: mappedLines,
      });

      updateStickyPrefs({
        lastLocationId: resolvedLocationId,
        lastSupplierName: supplierName.trim(),
        lastCompanyId: companyId,
      });
      setTxGroupId(makeSafeId('pur'));
      setInvoiceNo('');
      setNotes('');
      setAttachmentUrl('');
      setLines([{ itemId: '', enteredUnit: 'PCS', qty: '', unitPrice: '' }]);
      setHasUnsavedForm(false);
      showToast('success', tr(lang, 'ক্রয় সফলভাবে স্টকে যুক্ত হয়েছে!', 'Purchase posted and stock updated!'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {canPost && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 lg:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-[#064E3B] dark:text-emerald-400" />
              <h2 className="text-base font-bold">
                {tr(lang, 'নতুন ক্রয় / স্টক-ইন এন্ট্রি', 'New Purchase / Stock-In')}
              </h2>
            </div>
            <span className="text-xs text-slate-500 font-mono">ID: {txGroupId.slice(0, 14)}</span>
          </div>

          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            compact
            labelBn="কোন কোম্পানির নামে ক্রয়? *"
            labelEn="Purchasing Company *"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'তারিখ *', 'Date *')}</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'সময়', 'Time')}</label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'ইনভয়েস / ভাউচার নং', 'Invoice / Voucher No')}</label>
              <input
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="INV-2026-001"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'গুদাম / জায়গা (নিজে লিখুন) *', 'Store / Place (type freely) *')}</label>
              <input
                list="smsi-buy-places"
                required
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder={tr(lang, 'যেমন: প্রধান গুদাম, অফিস...', 'Type store or place name')}
                className="erp-input w-full rounded-lg px-3 py-2 text-sm"
              />
              <datalist id="smsi-buy-places">
                {knownLocations.map((w) => (
                  <option key={w.id} value={w.nameBn || w.name} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{tr(lang, 'সাপ্লায়ার / দোকানের নাম (নিজে লিখুন) *', 'Supplier / Shop (type freely) *')}</label>
              <input
                list="smsi-suppliers-list"
                required
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder={tr(lang, 'নাম লিখুন বা তালিকা থেকে বেছে নিন', 'Type or pick supplier name')}
                className="erp-input w-full rounded-lg px-3 py-2 text-sm"
              />
              <datalist id="smsi-suppliers-list">
                {supplierOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'পেমেন্ট অবস্থা', 'Payment Status')}</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'partial' | 'due')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
              >
                <option value="paid">{tr(lang, 'পরিশোধিত (Paid)', 'Paid')}</option>
                <option value="partial">{tr(lang, 'আংশিক (Partial)', 'Partial')}</option>
                <option value="due">{tr(lang, 'বাকি (Due)', 'Due')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'পেমেন্ট মাধ্যম', 'Payment Method')}</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
              >
                <option value="Cash">{tr(lang, 'নগদ (Cash)', 'Cash')}</option>
                <option value="Bank Transfer">{tr(lang, 'ব্যাংক ট্রান্সফার', 'Bank Transfer')}</option>
                <option value="bKash/Nagad">{tr(lang, 'বিকাশ / নগদ', 'bKash/Nagad')}</option>
                <option value="Cheque">{tr(lang, 'চেক', 'Cheque')}</option>
              </select>
            </div>
          </div>

          {/* Multi-Item Lines */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {tr(lang, 'আইটেম তালিকা', 'Purchase Items')}
              </h3>
              <button
                type="button"
                onClick={() =>
                  setLines([...lines, { itemId: '', enteredUnit: 'PCS', qty: '', unitPrice: '' }])
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {tr(lang, 'আরও আইটেম', 'Add Row')}
              </button>
            </div>

            {lines.map((line, idx) => {
              const selectedItem = activeItems.find((i) => i.id === line.itemId);
              const unitChoices = selectedItem
                ? [selectedItem.baseUnitCode, ...(selectedItem.alternateUnits?.map((a) => a.unitCode) || [])]
                : ['PCS'];
              const lineTotal = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
              return (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-end rounded-lg border border-[var(--border-subtle)] bg-slate-50/60 dark:bg-slate-900/30 p-3"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label className="block text-[11px] text-slate-500 mb-1">{tr(lang, 'আইটেম *', 'Item *')}</label>
                    <select
                      required
                      value={line.itemId}
                      onChange={(e) => handleSelectItem(idx, e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-sm"
                    >
                      <option value="">{tr(lang, 'আইটেম নির্বাচন করুন', 'Select item')}</option>
                      {activeItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.nameBn ? `${it.nameBn} (${it.name})` : it.name} [{it.baseUnitCode}]
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">{tr(lang, 'পরিমাণ *', 'Qty *')}</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0001"
                      required
                      value={line.qty}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx].qty = e.target.value;
                        setLines(next);
                        setHasUnsavedForm(true);
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">{tr(lang, 'ইউনিট', 'Unit')}</label>
                    <select
                      value={line.enteredUnit}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx].enteredUnit = e.target.value;
                        setLines(next);
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2 py-2 text-sm font-mono"
                    >
                      {unitChoices.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">{tr(lang, 'দর (৳)', 'Rate (৳)')}</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={line.unitPrice}
                      onChange={(e) => {
                        const next = [...lines];
                        next[idx].unitPrice = e.target.value;
                        setLines(next);
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-10 sm:col-span-1 text-right text-xs font-mono tabular-nums font-semibold py-2">
                    {formatBDTPlain(lineTotal, lang)}
                  </div>
                  <div className="col-span-2 sm:col-span-1 text-right">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                        className="p-2 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
              placeholder={tr(lang, 'রশিদ/ইনভয়েস লিংক (ঐচ্ছিক https://...)', 'Receipt/Invoice URL (optional)')}
              className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr(lang, 'মন্তব্য / নোট (ঐচ্ছিক)', 'Notes (optional)')}
              className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
            <div className="text-sm">
              <span className="text-slate-500">{tr(lang, 'মোট ক্রয় মূল্য:', 'Total Amount:')} </span>
              <span className="text-lg font-bold font-mono tabular-nums text-[#064E3B] dark:text-[#D4AF37]">
                {formatBDTPlain(totalAmount, lang)}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                {tr(lang, 'ড্রাফট সেভ', 'Save Draft')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-60"
              >
                {busy ? tr(lang, 'সংরক্ষণ হচ্ছে...', 'Posting...') : tr(lang, 'ক্রয় সম্পন্ন করুন', 'Post Purchase')}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Purchase History Table */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'ক্রয় ইতিহাস', 'Purchase History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'নম্বর / ইনভয়েস', 'No / Invoice')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'সাপ্লায়ার', 'Supplier')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'মোট (৳)', 'Total')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {purchaseHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-xs text-slate-500">
                    {tr(lang, 'কোনো ক্রয় রেকর্ড নেই।', 'No purchase records yet.')}
                  </td>
                </tr>
              ) : (
                purchaseHistory.map((t) => {
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 text-xs tabular-nums">{t.date}</td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${co.textClass}`}>
                        {lang === 'bn' ? co.shortNameBn : co.shortName}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">
                        <div>{t.txNumber}</div>
                        {t.invoiceNo && <div className="text-slate-500">{t.invoiceNo}</div>}
                      </td>
                      <td className="px-4 py-3 font-medium">{t.itemName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        <div>{t.supplierName || '—'}</div>
                        {t.destLocationName && (
                          <div className="text-[11px] text-slate-400">{t.destLocationName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {formatQty(t.qtyScaled, t.unit, lang)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatBDT(t.totalAmountScaled, lang)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
