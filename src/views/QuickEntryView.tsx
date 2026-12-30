import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ShoppingCart,
  ArrowUpRight,
  RotateCcw,
  CheckCircle2,
  ChevronRight,
  Package,
  MapPin,
  UserCheck,
} from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, InventoryItem, MasterType, TxStatus, TxType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  formatBDTPlain,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  makeSafeId,
  makeTxNumber,
  normalizeCompanyId,
  resolveLocationId,
  validateUnitDecimal,
} from '../utils/units';
import { postIssueBatch, postPurchaseBatch } from '../services/inventoryEngine';
import { CompanyPicker } from '../components/CompanyPicker';

type SimpleMode = 'buy' | 'issue' | 'return';

const QUICK_UNITS = [
  { code: 'KG', labelBn: 'কেজি', labelEn: 'KG', allowDec: true },
  { code: 'PCS', labelBn: 'পিস', labelEn: 'PCS', allowDec: false },
  { code: 'LTR', labelBn: 'লিটার', labelEn: 'LTR', allowDec: true },
  { code: 'M', labelBn: 'মিটার', labelEn: 'M', allowDec: true },
  { code: 'BOX', labelBn: 'বক্স', labelEn: 'BOX', allowDec: false },
  { code: 'PKT', labelBn: 'প্যাকেট', labelEn: 'PKT', allowDec: false },
  { code: 'BAG', labelBn: 'বস্তা', labelEn: 'BAG', allowDec: false },
  { code: 'SET', labelBn: 'সেট', labelEn: 'SET', allowDec: false },
];

export const QuickEntryView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    entryDefaultCompany,
    items,
    units,
    masterData,
    stockBalances,
    transactions,
    stickyPrefs,
    updateStickyPrefs,
    setActiveRoute,
    navigateWithParam,
    showToast,
  } = useERP();

  const isStaff = canPerform(profile?.role, 'staff');
  const isAdmin = canPerform(profile?.role, 'admin');

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const warehouses = useMemo(
    () =>
      masterData.filter(
        (m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive
      ),
    [masterData]
  );

  // Merge preset warehouses + any custom-typed locations that appear in stockBalances or transactions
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

  // Dynamic suggestion lists built from BOTH masterData AND user's previously typed transactions
  const recipientSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const m of masterData) {
      if ((m.type === MasterType.EMPLOYEE || m.type === MasterType.RECIPIENT) && m.name) {
        set.add(m.name);
      }
    }
    for (const t of transactions) {
      if (t.recipientName) set.add(t.recipientName);
    }
    return Array.from(set).slice(0, 40);
  }, [masterData, transactions]);

  const placeSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const m of masterData) {
      if (
        (m.type === MasterType.VESSEL || m.type === MasterType.GHAT || m.type === MasterType.OFFICE) &&
        m.name
      ) {
        set.add(m.nameBn || m.name);
      }
    }
    for (const t of transactions) {
      if (t.vesselName) set.add(t.vesselName);
      if (t.ghatName) set.add(t.ghatName);
    }
    return Array.from(set).slice(0, 40);
  }, [masterData, transactions]);

  const supplierSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const m of masterData) {
      if ((m.type === MasterType.SUPPLIER || m.type === MasterType.SHOP) && m.name) {
        set.add(m.name);
      }
    }
    for (const t of transactions) {
      if (t.supplierName) set.add(t.supplierName);
    }
    return Array.from(set).slice(0, 40);
  }, [masterData, transactions]);

  const defaultLocObj =
    knownLocations.find((l) => l.id === stickyPrefs.lastLocationId) || knownLocations[0];

  const [mode, setMode] = useState<SimpleMode>('buy');
  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  // Buy state (all place/supplier fields freely typed!)
  const [buyItemText, setBuyItemText] = useState('');
  const [buySelectedItemId, setBuySelectedItemId] = useState('');
  const [buyUnit, setBuyUnit] = useState('KG');
  const [buyQty, setBuyQty] = useState('');
  const [buyPriceMode, setBuyPriceMode] = useState<'total' | 'unit'>('total');
  const [buyPrice, setBuyPrice] = useState('');
  const [buySupplier, setBuySupplier] = useState(stickyPrefs.lastSupplierName || '');
  const [buyLocationText, setBuyLocationText] = useState(
    defaultLocObj?.nameBn || defaultLocObj?.name || 'প্রধান গুদাম'
  );
  const [buyNotes, setBuyNotes] = useState('');

  // Issue state (recipient AND place/vessel freely typed!)
  const [issueItemId, setIssueItemId] = useState('');
  const [issueQty, setIssueQty] = useState('');
  const [issueLocationId, setIssueLocationId] = useState(defaultLocObj?.id || 'wh_main');
  const [issueRecipient, setIssueRecipient] = useState('');
  const [issuePlace, setIssuePlace] = useState('');
  const [issueNotes, setIssueNotes] = useState('');

  const matchedBuyItem = useMemo(() => {
    if (buySelectedItemId) {
      return activeItems.find((i) => i.id === buySelectedItemId) || null;
    }
    const q = buyItemText.trim().toLowerCase();
    if (!q) return null;
    return (
      activeItems.find(
        (i) => i.name.toLowerCase() === q || (i.nameBn || '').toLowerCase() === q
      ) || null
    );
  }, [activeItems, buyItemText, buySelectedItemId]);

  const effectiveBuyUnit = matchedBuyItem ? matchedBuyItem.baseUnitCode : buyUnit;

  const issueItemStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of stockBalances) {
      if (
        normalizeCompanyId(b.companyId) === companyId &&
        b.locationId === issueLocationId
      ) {
        map.set(b.itemId, b.usableScaled || 0);
      }
    }
    return map;
  }, [stockBalances, issueLocationId, companyId]);

  const selectedIssueItem = useMemo(
    () => activeItems.find((i) => i.id === issueItemId) || null,
    [activeItems, issueItemId]
  );

  const selectedIssueAvailScaled = selectedIssueItem
    ? issueItemStockMap.get(selectedIssueItem.id) || 0
    : 0;

  const outstandingReturns = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.type === TxType.ISSUE &&
          t.status !== TxStatus.REVERSED &&
          t.isReturnable &&
          (t.returnedQtyScaled || 0) < t.qtyScaled &&
          (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
      ),
    [transactions, activeCompany]
  );

  const buySuggestions = useMemo(() => {
    const q = buyItemText.trim().toLowerCase();
    if (!q) return activeItems.slice(0, 6);
    return activeItems
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          (i.nameBn || '').toLowerCase().includes(q) ||
          i.sku.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [activeItems, buyItemText]);

  const handleQuickBuySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isStaff) return;

    const itemName = (matchedBuyItem ? matchedBuyItem.name : buyItemText).trim();
    const qtyNum = Number(buyQty);
    if (!itemName) {
      showToast('error', tr(lang, 'মালের নাম লিখুন বা নির্বাচন করুন।', 'Enter or select an item name.'));
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      showToast('error', tr(lang, 'সঠিক পরিমাণ লিখুন।', 'Enter a valid quantity.'));
      return;
    }

    const chosenUnit = effectiveBuyUnit;
    const isDecAllowed =
      QUICK_UNITS.find((u) => u.code === chosenUnit)?.allowDec ??
      units.find((u) => u.code === chosenUnit)?.allowDecimals ??
      true;

    if (units.length > 0 && !validateUnitDecimal(qtyNum, chosenUnit, units)) {
      showToast(
        'error',
        tr(lang, `${chosenUnit} এর জন্য পূর্ণসংখ্যা দিন।`, `${chosenUnit} requires a whole number.`)
      );
      return;
    }
    if (units.length === 0 && !isDecAllowed && !Number.isInteger(qtyNum)) {
      showToast(
        'error',
        tr(lang, `${chosenUnit} এর জন্য পূর্ণসংখ্যা দিন।`, `${chosenUnit} requires a whole number.`)
      );
      return;
    }

    const priceNum = Math.max(0, Number(buyPrice) || 0);
    const unitPrice = buyPriceMode === 'total' ? priceNum / qtyNum : priceNum;

    const typedLocationName = buyLocationText.trim() || tr(lang, 'প্রধান গুদাম', 'Main Store');
    const resolvedLocId = resolveLocationId(typedLocationName, knownLocations);

    setBusy(true);
    try {
      let targetItem: InventoryItem | null = matchedBuyItem;

      if (!targetItem) {
        if (!isAdmin) {
          showToast(
            'error',
            tr(
              lang,
              'নতুন আইটেম যোগ করতে Admin অনুমতি লাগবে। তালিকা থেকে আগের আইটেম বেছে নিন।',
              'Only Admin can create a brand-new item. Please pick an existing item.'
            )
          );
          setBusy(false);
          return;
        }

        if (!units.some((u) => u.code === chosenUnit)) {
          const uDef = QUICK_UNITS.find((u) => u.code === chosenUnit);
          await setDoc(doc(db, 'units', chosenUnit), {
            code: chosenUnit,
            name: uDef?.labelEn || chosenUnit,
            nameBn: uDef?.labelBn || chosenUnit,
            symbol: chosenUnit,
            allowDecimals: uDef?.allowDec ?? true,
            isActive: true,
            isSystem: true,
            createdBy: profile.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const newId = makeSafeId('itm');
        const sku = `SMSI-${Math.floor(1000 + Math.random() * 9000)}`;
        const newItemData = {
          sku,
          name: itemName.slice(0, 160),
          nameBn: itemName.slice(0, 160),
          categoryId: '',
          categoryName: tr(lang, 'সাধারণ', 'General'),
          baseUnitCode: chosenUnit,
          alternateUnits: [],
          minStockScaled: 0,
          reorderLevelScaled: 0,
          isReturnable: false,
          barcode: sku,
          description: '',
          isActive: true,
          hasTransactions: false,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'items', newId), newItemData);
        targetItem = { id: newId, ...newItemData };
      }

      const now = getDhakaNow();
      const co = getCompanyMeta(companyId);
      await postPurchaseBatch({
        user: profile,
        txGroupId: makeSafeId('pur'),
        companyId,
        date: now.date,
        time: now.time,
        supplierName: buySupplier.trim() || tr(lang, 'সাধারণ দোকান', 'General Supplier'),
        locationId: resolvedLocId,
        locationName: typedLocationName,
        paymentStatus: 'paid',
        paymentMethod: 'Cash',
        notes: buyNotes.trim(),
        lines: [
          {
            item: targetItem,
            qty: qtyNum,
            enteredUnit: chosenUnit,
            unitPrice,
          },
        ],
      });

      updateStickyPrefs({
        lastLocationId: resolvedLocId,
        lastSupplierName: buySupplier.trim(),
        lastCompanyId: companyId,
      });

      showToast(
        'success',
        tr(
          lang,
          `[${co.shortNameBn}] ${targetItem.nameBn || targetItem.name} (${qtyNum} ${chosenUnit}) — "${typedLocationName}" এ যোগ হয়েছে!`,
          `[${co.shortName}] Added ${qtyNum} ${chosenUnit} of ${targetItem.name} to "${typedLocationName}"!`
        )
      );
      setBuyItemText('');
      setBuySelectedItemId('');
      setBuyQty('');
      setBuyPrice('');
      setBuyNotes('');
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isStaff || !selectedIssueItem) return;

    const qtyNum = Number(issueQty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      showToast('error', tr(lang, 'সঠিক পরিমাণ লিখুন।', 'Enter a valid quantity.'));
      return;
    }

    const fromLoc = knownLocations.find((l) => l.id === issueLocationId);
    const co = getCompanyMeta(companyId);
    const now = getDhakaNow();
    setBusy(true);
    try {
      await postIssueBatch({
        user: profile,
        txGroupId: makeSafeId('iss'),
        companyId,
        date: now.date,
        time: now.time,
        challanNo: makeTxNumber('CH'),
        locationId: issueLocationId,
        locationName: fromLoc?.nameBn || fromLoc?.name || 'Main Store',
        recipientName: issueRecipient.trim() || tr(lang, 'স্টাফ', 'Staff'),
        vesselName: issuePlace.trim(),
        ghatName: issuePlace.trim(),
        notes: issueNotes.trim(),
        lines: [
          {
            item: selectedIssueItem,
            qty: qtyNum,
            enteredUnit: selectedIssueItem.baseUnitCode,
          },
        ],
      });

      updateStickyPrefs({ lastLocationId: issueLocationId, lastCompanyId: companyId });
      showToast(
        'success',
        tr(
          lang,
          `[${co.shortNameBn}] ${selectedIssueItem.nameBn || selectedIssueItem.name} (${qtyNum} ${selectedIssueItem.baseUnitCode}) ইস্যু হয়েছে!`,
          `[${co.shortName}] Issued ${qtyNum} ${selectedIssueItem.baseUnitCode} of ${selectedIssueItem.name}!`
        )
      );
      setIssueItemId('');
      setIssueQty('');
      setIssueRecipient('');
      setIssuePlace('');
      setIssueNotes('');
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const calculatedTotal =
    buyPrice && buyQty
      ? buyPriceMode === 'total'
        ? Number(buyPrice) || 0
        : (Number(buyPrice) || 0) * (Number(buyQty) || 0)
      : 0;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {tr(lang, 'সহজ এন্ট্রি', 'Simple Entry')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {tr(
            lang,
            'কাকে মাল দিলেন বা কোন জায়গায় রাখলেন—সবই আপনি নিজের মতো লিখে বসাতে পারবেন।',
            'Freely type any recipient, place, vessel, or store name — no locked preset list.'
          )}
        </p>
      </div>

      {/* Big 3-Button Mode Switcher */}
      <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border-subtle)]">
        {[
          {
            id: 'buy' as SimpleMode,
            label: tr(lang, 'মাল কিনলাম', 'Stock In'),
            sub: tr(lang, 'স্টক বাড়ান', 'Add Stock'),
            icon: ShoppingCart,
          },
          {
            id: 'issue' as SimpleMode,
            label: tr(lang, 'মাল দিলাম', 'Stock Out'),
            sub: tr(lang, 'স্টক কমান', 'Issue Item'),
            icon: ArrowUpRight,
          },
          {
            id: 'return' as SimpleMode,
            label: tr(lang, 'ফেরত এলো', 'Return'),
            sub: tr(lang, `${outstandingReturns.length}টি বাকি`, `${outstandingReturns.length} due`),
            icon: RotateCcw,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`rounded-xl px-3 py-3 text-left transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center gap-2 ${
                active
                  ? 'bg-[#081220] text-white ring-1 ring-[#D4AF37]/50 shadow-sm'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-[var(--surface-bg)]'
              }`}
            >
              <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-[#D4AF37]' : 'text-slate-400'}`} />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold leading-tight truncate">{tab.label}</div>
                <div className={`text-[11px] leading-tight truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  {tab.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Mode 1: Ultra-Simple Buy / Stock-In */}
      {mode === 'buy' && (
        <form onSubmit={(e) => void handleQuickBuySubmit(e)} className="erp-card rounded-2xl p-5 sm:p-7 space-y-5">
          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            labelBn="কোন কোম্পানির জন্য কিনছেন? *"
            labelEn="Buying for which company? *"
          />

          {/* Step 1: Item */}
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-900 dark:text-white">
              {tr(lang, '১. কি কিনলেন?', '1. What did you buy?')}
            </label>
            <input
              type="text"
              required
              value={buyItemText}
              onChange={(e) => {
                setBuyItemText(e.target.value);
                setBuySelectedItemId('');
              }}
              placeholder={tr(lang, 'যেমন: দড়ি, ডিজেল, রং, বালতি, সেফটি জুতা...', 'e.g. Rope, Diesel, Paint, Helmet...')}
              className="erp-input w-full rounded-xl px-4 py-3 text-base font-medium"
            />
            {matchedBuyItem ? (
              <div className="text-xs text-[#064E3B] dark:text-emerald-400 flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {tr(
                  lang,
                  `তালিকার আইটেম: ${matchedBuyItem.nameBn || matchedBuyItem.name} (ইউনিট: ${matchedBuyItem.baseUnitCode})`,
                  `Existing item: ${matchedBuyItem.name} (Unit: ${matchedBuyItem.baseUnitCode})`
                )}
              </div>
            ) : buyItemText.trim() ? (
              <div className="text-xs text-[#0F766E] dark:text-teal-400 font-medium">
                {isAdmin
                  ? tr(
                      lang,
                      'নতুন আইটেম হিসেবে তৈরি হয়ে সরাসরি স্টকে যোগ হবে।',
                      'Will be created automatically and added to stock.'
                    )
                  : tr(
                      lang,
                      'নিচের তালিকা থেকে একটি বিদ্যমান আইটেম বেছে নিন।',
                      'Please pick an existing item from the list below.'
                    )}
              </div>
            ) : null}

            {!matchedBuyItem && buySuggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {buySuggestions.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setBuySelectedItemId(it.id);
                      setBuyItemText(it.nameBn || it.name);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 text-xs font-medium hover:border-[#0F766E] cursor-pointer"
                  >
                    {it.nameBn || it.name} <span className="font-mono text-slate-500">({it.baseUnitCode})</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Step 2: Unit Selection */}
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-900 dark:text-white">
              {tr(lang, '২. কোন হিসাবে (ইউনিট)?', '2. Unit (KG / PCS / LTR)')}
            </label>
            <div className="grid grid-cols-4 gap-2">
              {QUICK_UNITS.map((u) => {
                const selected = effectiveBuyUnit === u.code;
                const locked = Boolean(matchedBuyItem && matchedBuyItem.baseUnitCode !== u.code);
                return (
                  <button
                    key={u.code}
                    type="button"
                    disabled={locked}
                    onClick={() => setBuyUnit(u.code)}
                    className={`rounded-xl border px-2 py-2.5 text-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      selected
                        ? 'bg-[#081220] border-[#D4AF37] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[#0F766E]/60'
                    }`}
                  >
                    <div className="text-sm font-bold leading-tight">
                      {lang === 'bn' ? u.labelBn : u.labelEn}
                    </div>
                    <div className={`text-[11px] font-mono ${selected ? 'text-[#D4AF37]' : 'text-slate-500'}`}>
                      {u.code}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Quantity & Price */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900 dark:text-white">
                {tr(lang, `৩. পরিমাণ (${effectiveBuyUnit}) *`, `3. Quantity (${effectiveBuyUnit}) *`)}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={buyQty}
                onChange={(e) => setBuyQty(e.target.value)}
                placeholder={effectiveBuyUnit === 'PCS' ? '10' : '5.5'}
                className="erp-input w-full rounded-xl px-4 py-3 text-lg font-mono font-bold tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-bold text-slate-900 dark:text-white">
                  {tr(lang, '৪. দাম (টাকা)', '4. Price (BDT)')}
                </label>
                <div className="flex items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setBuyPriceMode('total')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      buyPriceMode === 'total'
                        ? 'bg-[#064E3B] text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tr(lang, 'মোট', 'Total')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBuyPriceMode('unit')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      buyPriceMode === 'unit'
                        ? 'bg-[#064E3B] text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tr(lang, 'প্রতিটি', 'Per unit')}
                  </button>
                </div>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                value={buyPrice}
                onChange={(e) => setBuyPrice(e.target.value)}
                placeholder="0"
                className="erp-input w-full rounded-xl px-4 py-3 text-lg font-mono font-bold tabular-nums"
              />
            </div>
          </div>

          {/* Freely Typed Supplier & Custom Place */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <UserCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                {tr(lang, 'কার কাছ থেকে কিনলেন (নিজে লিখুন)', 'Supplier / Shop (type freely)')}
              </label>
              <input
                list="quick-suppliers"
                value={buySupplier}
                onChange={(e) => setBuySupplier(e.target.value)}
                placeholder={tr(lang, 'দোকান বা ব্যক্তির নাম লিখুন', 'Type shop or person name')}
                className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              <datalist id="quick-suppliers">
                {supplierSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#D4AF37]" />
                {tr(lang, 'কোথায় রাখবেন / জায়গার নাম (নিজে লিখুন)', 'Store / Place (type freely)')}
              </label>
              <input
                list="quick-places-buy"
                value={buyLocationText}
                onChange={(e) => setBuyLocationText(e.target.value)}
                placeholder={tr(lang, 'যেমন: চট্টগ্রাম অফিস, প্রধান গুদাম...', 'e.g. Main Store, Office, Boat...')}
                className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              <datalist id="quick-places-buy">
                {knownLocations.map((w) => (
                  <option key={w.id} value={w.nameBn || w.name} />
                ))}
              </datalist>
            </div>
          </div>

          <input
            type="text"
            value={buyNotes}
            onChange={(e) => setBuyNotes(e.target.value)}
            placeholder={tr(lang, 'ছোট নোট (ঐচ্ছিক)', 'Short note (optional)')}
            className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />

          <button
            type="submit"
            disabled={busy || !isStaff}
            className="w-full rounded-xl bg-[#064E3B] hover:bg-[#043B2D] text-white py-3.5 text-base font-bold transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
          >
            {busy
              ? tr(lang, 'সেভ হচ্ছে...', 'Saving...')
              : calculatedTotal > 0
                ? tr(
                    lang,
                    `সেভ করুন · ${formatBDTPlain(calculatedTotal, lang)}`,
                    `Save Stock In · ${formatBDTPlain(calculatedTotal, lang)}`
                  )
                : tr(lang, 'সেভ করুন (স্টকে যোগ হবে)', 'Save Stock In')}
          </button>
        </form>
      )}

      {/* Mode 2: Ultra-Simple Issue / Stock-Out (Freely Typed Recipient & Place!) */}
      {mode === 'issue' && (
        <form onSubmit={(e) => void handleQuickIssueSubmit(e)} className="erp-card rounded-2xl p-5 sm:p-7 space-y-5">
          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            labelBn="কোন কোম্পানির স্টক থেকে দিচ্ছেন? *"
            labelEn="Issuing from which company? *"
          />

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-slate-900 dark:text-white">
              {tr(lang, '১. কোন মাল দিচ্ছেন? *', '1. Select Item *')}
            </label>
            <select
              required
              value={issueItemId}
              onChange={(e) => setIssueItemId(e.target.value)}
              className="erp-input w-full rounded-xl px-4 py-3 text-sm font-medium"
            >
              <option value="">{tr(lang, 'তালিকা থেকে বেছে নিন', 'Choose an item')}</option>
              {activeItems.map((it) => {
                const avail = issueItemStockMap.get(it.id) || 0;
                return (
                  <option key={it.id} value={it.id}>
                    {it.nameBn || it.name} — {tr(lang, 'মজুদ:', 'Stock:')} {formatQty(avail, it.baseUnitCode, lang)}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900 dark:text-white">
                {tr(
                  lang,
                  `২. পরিমাণ (${selectedIssueItem?.baseUnitCode || 'ইউনিট'}) *`,
                  `2. Quantity (${selectedIssueItem?.baseUnitCode || 'unit'}) *`
                )}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={issueQty}
                onChange={(e) => setIssueQty(e.target.value)}
                placeholder="1"
                className="erp-input w-full rounded-xl px-4 py-3 text-lg font-mono font-bold tabular-nums"
              />
              {selectedIssueItem && (
                <div className="text-xs text-slate-500 font-mono">
                  {tr(lang, 'বর্তমান মজুদ:', 'Available:')}{' '}
                  <strong className={selectedIssueAvailScaled > 0 ? 'text-[#064E3B] dark:text-emerald-400' : 'text-rose-600'}>
                    {formatQty(selectedIssueAvailScaled, selectedIssueItem.baseUnitCode, lang)}
                  </strong>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900 dark:text-white">
                {tr(lang, 'যে জায়গা থেকে স্টক কাটবে', 'Deduct From Store')}
              </label>
              <select
                value={issueLocationId}
                onChange={(e) => setIssueLocationId(e.target.value)}
                className="erp-input w-full rounded-xl px-4 py-3 text-sm"
              >
                {knownLocations.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nameBn || w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <UserCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                {tr(lang, '৩. কাকে দিলেন (নিজে লিখুন) *', '3. Who received it? (type freely) *')}
              </label>
              <input
                list="quick-recipients"
                required
                value={issueRecipient}
                onChange={(e) => setIssueRecipient(e.target.value)}
                placeholder={tr(lang, 'যার হাতে দিলেন তার নাম লিখুন...', 'Type person or team name...')}
                className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              <datalist id="quick-recipients">
                {recipientSuggestions.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#D4AF37]" />
                {tr(lang, '৪. কোন জায়গায় দিলেন (নিজে লিখুন)', '4. Place / Ghat / Vessel (type freely)')}
              </label>
              <input
                list="quick-places-issue"
                value={issuePlace}
                onChange={(e) => setIssuePlace(e.target.value)}
                placeholder={tr(lang, 'যেমন: ঘাট, জাহাজ, অফিস বা ঠিকানা...', 'e.g. Ghat, Vessel, Site, Office...')}
                className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
              <datalist id="quick-places-issue">
                {placeSuggestions.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>

          <input
            type="text"
            value={issueNotes}
            onChange={(e) => setIssueNotes(e.target.value)}
            placeholder={tr(lang, 'মন্তব্য / কাজ (ঐচ্ছিক)', 'Purpose / note (optional)')}
            className="erp-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />

          <button
            type="submit"
            disabled={busy || !isStaff || !selectedIssueItem}
            className="w-full rounded-xl bg-[#D4AF37] hover:bg-[#c59f2a] text-[#081220] py-3.5 text-base font-bold transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
          >
            {busy
              ? tr(lang, 'সেভ হচ্ছে...', 'Saving...')
              : tr(lang, 'ইস্যু সেভ করুন (স্টক কমবে)', 'Save Issue')}
          </button>
        </form>
      )}

      {/* Mode 3: 1-Click Return List */}
      {mode === 'return' && (
        <div className="erp-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {tr(lang, 'ফেরতযোগ্য বকেয়া তালিকা', 'Pending Returns')}
            </h3>
            <button
              type="button"
              onClick={() => setActiveRoute('return')}
              className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              {tr(lang, 'বিস্তারিত রিটার্ন পেজ →', 'Full Return Page →')}
            </button>
          </div>
          {outstandingReturns.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Package className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm text-slate-500">
                {tr(lang, 'কোনো ফেরতযোগ্য বকেয়া মাল নেই।', 'No outstanding returnables right now.')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {outstandingReturns.map((t) => {
                const remain = t.qtyScaled - (t.returnedQtyScaled || 0);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => navigateWithParam('return', t.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {t.itemName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        <span className={getCompanyMeta(t.companyId).textClass}>
                          {lang === 'bn'
                            ? getCompanyMeta(t.companyId).shortNameBn
                            : getCompanyMeta(t.companyId).shortName}
                        </span>
                        {' · '}
                        {t.recipientName || t.vesselName || '—'} · {t.date}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-bold text-amber-600 dark:text-amber-400">
                        {formatQty(remain, t.unit, lang)}
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="text-center text-xs text-slate-500 pt-1">
        {tr(lang, 'ইনভয়েস, একাধিক আইটেম একসাথে বা চালান প্রিন্ট করতে চান? ', 'Need multi-item invoice or printable challan? ')}
        <button
          type="button"
          onClick={() => setActiveRoute(mode === 'issue' ? 'issue' : 'purchase')}
          className="font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer"
        >
          {tr(lang, 'বিস্তারিত ফর্ম খুলুন', 'Open Full Form')}
        </button>
      </div>
    </div>
  );
};
