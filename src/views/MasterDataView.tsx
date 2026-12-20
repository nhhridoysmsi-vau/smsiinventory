import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Plus, Search, Archive, Edit2, Upload, Check, X } from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import {
  AlternateUnitConversion,
  InventoryItem,
  MasterRecord,
  MasterType,
  MeasurementUnit,
} from '../types/erp';
import { canPerform, MASTER_TYPE_LABELS, tr } from '../i18n/translations';
import { makeSafeId, scaleQty, unscaleQty } from '../utils/units';
import { isMasterRecordReferenced, isUnitReferenced, logAudit } from '../services/inventoryEngine';
import { parseUploadedExcel } from '../services/exportService';

type MasterTab = 'items' | 'units' | MasterType;

export const MasterDataView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, items, units, masterData, transactions, showToast } = useERP();
  const isAdmin = canPerform(profile?.role, 'admin');

  const [tab, setTab] = useState<MasterTab>('items');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Item form modal
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [iSku, setISku] = useState('');
  const [iName, setIName] = useState('');
  const [iNameBn, setINameBn] = useState('');
  const [iCategoryId, setICategoryId] = useState('');
  const [iBaseUnit, setIBaseUnit] = useState('PCS');
  const [iMinStock, setIMinStock] = useState('0');
  const [iReorder, setIReorder] = useState('0');
  const [iReturnable, setIReturnable] = useState(false);
  const [iBarcode, setIBarcode] = useState('');
  const [iDesc, setIDesc] = useState('');
  const [iAltUnits, setIAltUnits] = useState<AlternateUnitConversion[]>([]);

  // Unit form
  const [uCode, setUCode] = useState('');
  const [uName, setUName] = useState('');
  const [uNameBn, setUNameBn] = useState('');
  const [uSymbol, setUSymbol] = useState('');
  const [uAllowDec, setUAllowDec] = useState(false);

  // Generic master form
  const [editingMaster, setEditingMaster] = useState<MasterRecord | null>(null);
  const [mCode, setMCode] = useState('');
  const [mName, setMName] = useState('');
  const [mNameBn, setMNameBn] = useState('');
  const [mContact, setMContact] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mNotes, setMNotes] = useState('');

  const [busy, setBusy] = useState(false);

  const categories = useMemo(
    () => masterData.filter((m) => m.type === MasterType.CATEGORY && m.isActive),
    [masterData]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (!showArchived && !it.isActive) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.nameBn || '').toLowerCase().includes(q) ||
        it.sku.toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, showArchived]);

  const filteredMaster = useMemo(() => {
    if (tab === 'items' || tab === 'units') return [];
    const q = search.trim().toLowerCase();
    return masterData.filter((m) => {
      if (m.type !== tab) return false;
      if (!showArchived && !m.isActive) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.nameBn || '').toLowerCase().includes(q) ||
        (m.code || '').toLowerCase().includes(q)
      );
    });
  }, [masterData, tab, search, showArchived]);

  const openNewItem = () => {
    setEditingItem(null);
    setISku(`SMSI-${Math.floor(1000 + Math.random() * 9000)}`);
    setIName('');
    setINameBn('');
    setICategoryId(categories[0]?.id || '');
    setIBaseUnit(units[0]?.code || 'PCS');
    setIMinStock('0');
    setIReorder('5');
    setIReturnable(false);
    setIBarcode('');
    setIDesc('');
    setIAltUnits([]);
    setItemModalOpen(true);
  };

  const openEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setISku(item.sku);
    setIName(item.name);
    setINameBn(item.nameBn || '');
    setICategoryId(item.categoryId || '');
    setIBaseUnit(item.baseUnitCode);
    setIMinStock(String(unscaleQty(item.minStockScaled)));
    setIReorder(String(unscaleQty(item.reorderLevelScaled)));
    setIReturnable(item.isReturnable);
    setIBarcode(item.barcode || '');
    setIDesc(item.description || '');
    setIAltUnits(item.alternateUnits || []);
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    if (!iName.trim() || !iSku.trim() || !iBaseUnit) {
      showToast('error', tr(lang, 'আইটেম কোড, নাম এবং বেস ইউনিট আবশ্যক।', 'SKU, Name, and Base Unit are required.'));
      return;
    }

    // Duplicate detection
    const dup = items.find(
      (x) =>
        x.id !== editingItem?.id &&
        (x.sku.toLowerCase() === iSku.trim().toLowerCase() ||
          x.name.toLowerCase() === iName.trim().toLowerCase())
    );
    if (dup) {
      showToast(
        'warning',
        tr(
          lang,
          `একই নাম বা কোডের আইটেম আগেই আছে: ${dup.name} (${dup.sku})`,
          `Duplicate item found: ${dup.name} (${dup.sku})`
        )
      );
      return;
    }

    const cat = categories.find((c) => c.id === iCategoryId);
    const cleanedAlts = iAltUnits.filter((a) => a.unitCode && a.unitCode !== iBaseUnit && a.factorToBase > 0).slice(0, 8);

    setBusy(true);
    try {
      const id = editingItem?.id || makeSafeId('itm');
      if (editingItem) {
        await updateDoc(doc(db, 'items', id), {
          sku: iSku.trim().slice(0, 64),
          name: iName.trim().slice(0, 160),
          nameBn: iNameBn.trim().slice(0, 160),
          categoryId: iCategoryId,
          categoryName: cat?.name || '',
          // Lock base unit if transactions exist!
          baseUnitCode: editingItem.hasTransactions ? editingItem.baseUnitCode : iBaseUnit,
          alternateUnits: cleanedAlts,
          minStockScaled: scaleQty(Number(iMinStock) || 0),
          reorderLevelScaled: scaleQty(Number(iReorder) || 0),
          isReturnable: iReturnable,
          barcode: iBarcode.trim().slice(0, 100) || iSku.trim().slice(0, 100),
          description: iDesc.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'items', id), {
          sku: iSku.trim().slice(0, 64),
          name: iName.trim().slice(0, 160),
          nameBn: iNameBn.trim().slice(0, 160),
          categoryId: iCategoryId,
          categoryName: cat?.name || '',
          baseUnitCode: iBaseUnit,
          alternateUnits: cleanedAlts,
          minStockScaled: scaleQty(Number(iMinStock) || 0),
          reorderLevelScaled: scaleQty(Number(iReorder) || 0),
          isReturnable: iReturnable,
          barcode: iBarcode.trim().slice(0, 100) || iSku.trim().slice(0, 100),
          description: iDesc.trim().slice(0, 500),
          isActive: true,
          hasTransactions: false,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await logAudit({
        user: profile,
        action: editingItem ? 'ITEM_UPDATED' : 'ITEM_CREATED',
        entityType: 'item',
        entityId: id,
        summary: `${editingItem ? 'আইটেম হালনাগাদ' : 'নতুন আইটেম'}: ${iName.trim()} (${iSku.trim()}, ইউনিট: ${iBaseUnit})`,
      });
      showToast('success', tr(lang, 'আইটেম সফলভাবে সংরক্ষিত হয়েছে।', 'Item saved successfully.'));
      setItemModalOpen(false);
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const toggleItemArchive = async (item: InventoryItem) => {
    if (!profile || !isAdmin) return;
    try {
      await updateDoc(doc(db, 'items', item.id), {
        isActive: !item.isActive,
        updatedAt: serverTimestamp(),
      });
      showToast(
        'info',
        item.isActive
          ? tr(lang, 'আইটেম আর্কাইভ করা হয়েছে।', 'Item archived.')
          : tr(lang, 'আইটেম পুনরায় সক্রিয় করা হয়েছে।', 'Item restored.')
      );
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    }
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    const code = uCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code || !uName.trim() || !uSymbol.trim()) {
      showToast('error', tr(lang, 'ইউনিট কোড, নাম ও চিহ্ন আবশ্যক।', 'Unit code, name, and symbol are required.'));
      return;
    }
    if (units.some((u) => u.code === code)) {
      showToast('warning', tr(lang, 'এই ইউনিট কোডটি আগেই বিদ্যমান।', 'This unit code already exists.'));
      return;
    }
    setBusy(true);
    try {
      await setDoc(doc(db, 'units', code), {
        code,
        name: uName.trim().slice(0, 80),
        nameBn: uNameBn.trim().slice(0, 80),
        symbol: uSymbol.trim().slice(0, 16),
        allowDecimals: uAllowDec,
        isActive: true,
        isSystem: false,
        createdBy: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'UNIT_CREATED',
        entityType: 'unit',
        entityId: code,
        summary: `নতুন পরিমাপ ইউনিট: ${code} (${uName.trim()})`,
      });
      setUCode('');
      setUName('');
      setUNameBn('');
      setUSymbol('');
      setUAllowDec(false);
      showToast('success', tr(lang, 'নতুন ইউনিট যুক্ত হয়েছে।', 'Measurement unit added.'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin || tab === 'items' || tab === 'units') return;
    if (!mName.trim()) {
      showToast('error', tr(lang, 'নাম আবশ্যক।', 'Name is required.'));
      return;
    }
    const dup = masterData.find(
      (m) =>
        m.type === tab &&
        m.id !== editingMaster?.id &&
        m.name.toLowerCase() === mName.trim().toLowerCase()
    );
    if (dup) {
      showToast('warning', tr(lang, `একই নামে রেকর্ড আগেই আছে: ${dup.name}`, `Duplicate record exists: ${dup.name}`));
      return;
    }
    setBusy(true);
    try {
      const id = editingMaster?.id || makeSafeId(tab.slice(0, 5));
      if (editingMaster) {
        await updateDoc(doc(db, 'masterData', id), {
          code: mCode.trim().slice(0, 64),
          name: mName.trim().slice(0, 140),
          nameBn: mNameBn.trim().slice(0, 140),
          contact: mContact.trim().slice(0, 80),
          address: mAddress.trim().slice(0, 240),
          notes: mNotes.trim().slice(0, 400),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'masterData', id), {
          type: tab,
          code: mCode.trim().slice(0, 64),
          name: mName.trim().slice(0, 140),
          nameBn: mNameBn.trim().slice(0, 140),
          contact: mContact.trim().slice(0, 80),
          address: mAddress.trim().slice(0, 240),
          notes: mNotes.trim().slice(0, 400),
          isActive: true,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingMaster(null);
      setMCode('');
      setMName('');
      setMNameBn('');
      setMContact('');
      setMAddress('');
      setMNotes('');
      showToast('success', tr(lang, 'রেকর্ড সংরক্ষিত হয়েছে।', 'Master record saved.'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleExcelItemImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile || !isAdmin) return;
    setBusy(true);
    try {
      const rows = await parseUploadedExcel(file);
      let imported = 0;
      let skipped = 0;
      for (const r of rows) {
        const name = String(r['Name'] || r['name'] || r['ItemName'] || '').trim();
        const unit = String(r['Unit'] || r['unit'] || r['BaseUnit'] || 'PCS').trim().toUpperCase();
        const sku =
          String(r['SKU'] || r['sku'] || r['Code'] || '').trim() ||
          `IMP-${Math.floor(10000 + Math.random() * 89999)}`;
        if (!name) continue;
        if (items.some((x) => x.name.toLowerCase() === name.toLowerCase() || x.sku.toLowerCase() === sku.toLowerCase())) {
          skipped++;
          continue;
        }
        const id = makeSafeId('itm');
        await setDoc(doc(db, 'items', id), {
          sku: sku.slice(0, 64),
          name: name.slice(0, 160),
          nameBn: String(r['NameBn'] || r['nameBn'] || '').trim().slice(0, 160),
          categoryName: String(r['Category'] || r['category'] || '').trim().slice(0, 140),
          baseUnitCode: unit.slice(0, 24),
          alternateUnits: [],
          minStockScaled: scaleQty(Number(r['MinStock'] || 0)),
          reorderLevelScaled: scaleQty(Number(r['ReorderLevel'] || 0)),
          isReturnable: String(r['Returnable'] || '').toLowerCase() === 'yes' || r['Returnable'] === true,
          barcode: sku.slice(0, 100),
          description: String(r['Description'] || '').trim().slice(0, 500),
          isActive: true,
          hasTransactions: false,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        imported++;
      }
      showToast(
        'success',
        tr(
          lang,
          `Excel ইমপোর্ট সম্পন্ন: ${imported}টি নতুন আইটেম যুক্ত, ${skipped}টি ডুপ্লিকেট বাদ।`,
          `Excel import complete: ${imported} added, ${skipped} duplicates skipped.`
        )
      );
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const tabList: Array<{ id: MasterTab; label: string }> = [
    { id: 'items', label: tr(lang, 'আইটেম মাস্টার', 'Items') },
    { id: 'units', label: tr(lang, 'পরিমাপ ইউনিট', 'Units') },
    ...(Object.values(MasterType) as MasterType[]).map((t) => ({
      id: t,
      label: MASTER_TYPE_LABELS[t][lang],
    })),
  ];

  return (
    <div className="space-y-5">
      {/* Sub-Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {tabList.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setSearch('');
              setEditingMaster(null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              tab === t.id
                ? 'bg-[#064E3B] text-white'
                : 'bg-white dark:bg-[#0E1B2E] border border-[var(--border-subtle)] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr(lang, 'নাম, কোড বা বারকোড খুঁজুন...', 'Search name, code, or barcode...')}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] text-sm focus:border-[#064E3B] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            {tr(lang, 'আর্কাইভ দেখান', 'Show Archived')}
          </label>
          {tab === 'items' && isAdmin && (
            <>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E1B2E] px-3 py-2 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" />
                {tr(lang, 'Excel ইমপোর্ট', 'Import XLSX')}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void handleExcelItemImport(e)}
                />
              </label>
              <button
                type="button"
                onClick={openNewItem}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#064E3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {tr(lang, 'নতুন আইটেম', 'Add Item')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ITEMS TAB */}
      {tab === 'items' && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'SKU / কোড', 'SKU')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেমের নাম', 'Item Name')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ক্যাটাগরি', 'Category')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'বেস ইউনিট ও রূপান্তর', 'Unit & Conversions')}</th>
                  <th className="px-4 py-3 text-right font-medium">{tr(lang, 'রিঅর্ডার', 'Reorder')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ধরন', 'Type')}</th>
                  {isAdmin && <th className="px-4 py-3 text-right font-medium">{tr(lang, 'অ্যাকশন', 'Actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-slate-500">
                      {tr(lang, 'কোনো আইটেম পাওয়া যায়নি।', 'No items found.')}
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <tr key={item.id} className={!item.isActive ? 'opacity-50' : ''}>
                      <td className="px-4 py-3 font-mono text-xs">{item.sku}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{item.name}</div>
                        {item.nameBn && <div className="text-xs text-slate-500">{item.nameBn}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        {item.categoryName || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-mono font-semibold text-[#064E3B] dark:text-emerald-400">
                          {item.baseUnitCode}
                        </span>
                        {item.alternateUnits && item.alternateUnits.length > 0 && (
                          <span className="text-slate-500 ml-1">
                            ({item.alternateUnits.map((a) => `1 ${a.unitCode}=${a.factorToBase} ${item.baseUnitCode}`).join(', ')})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {unscaleQty(item.reorderLevelScaled)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {item.isReturnable ? tr(lang, 'ফেরতযোগ্য', 'Returnable') : tr(lang, 'ব্যবহার্য', 'Consumable')}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditItem(item)}
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            title={tr(lang, 'সম্পাদনা', 'Edit')}
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleItemArchive(item)}
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-600 cursor-pointer"
                            title={tr(lang, 'আর্কাইভ / সক্রিয়', 'Archive / Restore')}
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* UNITS TAB */}
      {tab === 'units' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {isAdmin && (
            <form
              onSubmit={(e) => void handleSaveUnit(e)}
              className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3.5 h-fit"
            >
              <h3 className="text-sm font-bold">{tr(lang, 'নতুন পরিমাপ ইউনিট যোগ করুন', 'Create Custom Unit')}</h3>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'ইউনিট কোড (ইংরেজি বড় হাতের)*', 'Unit Code *')}</label>
                <input
                  value={uCode}
                  onChange={(e) => setUCode(e.target.value.toUpperCase())}
                  placeholder="COIL, DRUM, CAN"
                  required
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'ইংরেজি নাম *', 'English Name *')}</label>
                <input
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  placeholder="Drum"
                  required
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{tr(lang, 'বাংলা নাম', 'Bengali Name')}</label>
                  <input
                    value={uNameBn}
                    onChange={(e) => setUNameBn(e.target.value)}
                    placeholder="ড্রাম"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{tr(lang, 'সংক্ষিপ্ত চিহ্ন *', 'Symbol *')}</label>
                  <input
                    value={uSymbol}
                    onChange={(e) => setUSymbol(e.target.value)}
                    placeholder="DRM"
                    required
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={uAllowDec}
                  onChange={(e) => setUAllowDec(e.target.checked)}
                />
                {tr(lang, 'দশমিক পরিমাণ অনুমোদিত (যেমন: 1.5 KG)', 'Allow decimal quantities (e.g. 1.5)')}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#064E3B] py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-60"
              >
                {tr(lang, 'ইউনিট সংরক্ষণ করুন', 'Save Unit')}
              </button>
            </form>
          )}
          <div className={`${isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোড', 'Code')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'নাম', 'Name')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'দশমিক?', 'Decimals')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ব্যবহৃত?', 'In Use')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {units.map((u: MeasurementUnit) => {
                  const used = isUnitReferenced(u, items);
                  return (
                    <tr key={u.code}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold">{u.code}</td>
                      <td className="px-4 py-3">{u.name} {u.nameBn ? `· ${u.nameBn}` : ''}</td>
                      <td className="px-4 py-3 text-xs">{u.allowDecimals ? tr(lang, 'হ্যাঁ', 'Yes') : tr(lang, 'পূর্ণসংখ্যা', 'Whole Only')}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {used ? tr(lang, 'ব্যবহৃত (লকড)', 'Referenced') : tr(lang, 'নতুন', 'Unused')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* GENERIC MASTER DATA TABS */}
      {tab !== 'items' && tab !== 'units' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {isAdmin && (
            <form
              onSubmit={(e) => void handleSaveMaster(e)}
              className="lg:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3 h-fit"
            >
              <h3 className="text-sm font-bold">
                {editingMaster
                  ? tr(lang, 'রেকর্ড সম্পাদনা করুন', 'Edit Record')
                  : tr(lang, `নতুন ${MASTER_TYPE_LABELS[tab][lang]} যোগ করুন`, `Add ${MASTER_TYPE_LABELS[tab].en}`)}
              </h3>
              <input
                value={mCode}
                onChange={(e) => setMCode(e.target.value)}
                placeholder={tr(lang, 'কোড (ঐচ্ছিক)', 'Code (optional)')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
              />
              <input
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder={tr(lang, 'নাম (ইংরেজি বা বাংলা) *', 'Name *')}
                required
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <input
                value={mNameBn}
                onChange={(e) => setMNameBn(e.target.value)}
                placeholder={tr(lang, 'বাংলা নাম (ঐচ্ছিক)', 'Bengali Name (optional)')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <input
                value={mContact}
                onChange={(e) => setMContact(e.target.value)}
                placeholder={tr(lang, 'ফোন / যোগাযোগ (ঐচ্ছিক)', 'Contact (optional)')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <input
                value={mAddress}
                onChange={(e) => setMAddress(e.target.value)}
                placeholder={tr(lang, 'ঠিকানা / অবস্থান (ঐচ্ছিক)', 'Address (optional)')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <textarea
                value={mNotes}
                onChange={(e) => setMNotes(e.target.value)}
                rows={2}
                placeholder={tr(lang, 'মন্তব্য', 'Notes')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 rounded-lg bg-[#064E3B] py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
                >
                  {editingMaster ? tr(lang, 'হালনাগাদ', 'Update') : tr(lang, 'সংরক্ষণ', 'Save')}
                </button>
                {editingMaster && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMaster(null);
                      setMCode('');
                      setMName('');
                      setMNameBn('');
                      setMContact('');
                      setMAddress('');
                      setMNotes('');
                    }}
                    className="px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                  >
                    {tr(lang, 'বাতিল', 'Cancel')}
                  </button>
                )}
              </div>
            </form>
          )}

          <div className={`${isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোড', 'Code')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'নাম', 'Name')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'যোগাযোগ', 'Contact')}</th>
                  <th className="px-4 py-3 text-left font-medium">{tr(lang, 'রেফারেন্স', 'Status')}</th>
                  {isAdmin && <th className="px-4 py-3 text-right font-medium">{tr(lang, 'অ্যাকশন', 'Actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredMaster.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-xs text-slate-500">
                      {tr(lang, 'কোনো রেকর্ড নেই।', 'No records yet.')}
                    </td>
                  </tr>
                ) : (
                  filteredMaster.map((m) => {
                    const referenced = isMasterRecordReferenced(m, items, transactions);
                    return (
                      <tr key={m.id} className={!m.isActive ? 'opacity-50' : ''}>
                        <td className="px-4 py-3 font-mono text-xs">{m.code || '—'}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{m.name}</div>
                          {m.nameBn && <div className="text-xs text-slate-500">{m.nameBn}</div>}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">{m.contact || '—'}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {referenced ? tr(lang, 'লেনদেনে যুক্ত (সুরক্ষিত)', 'Referenced') : m.isActive ? tr(lang, 'সক্রিয়', 'Active') : tr(lang, 'আর্কাইভড', 'Archived')}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMaster(m);
                                setMCode(m.code || '');
                                setMName(m.name);
                                setMNameBn(m.nameBn || '');
                                setMContact(m.contact || '');
                                setMAddress(m.address || '');
                                setMNotes(m.notes || '');
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await updateDoc(doc(db, 'masterData', m.id), {
                                  isActive: !m.isActive,
                                  updatedAt: serverTimestamp(),
                                });
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-600 cursor-pointer"
                              title={tr(lang, 'আর্কাইভ', 'Archive')}
                            >
                              {m.isActive ? <Archive className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Item Add/Edit Modal */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-auto">
          <form
            onSubmit={(e) => void handleSaveItem(e)}
            className="w-full max-w-2xl rounded-xl bg-white dark:bg-[#0E1B2E] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 my-8"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-bold">
                {editingItem
                  ? tr(lang, 'আইটেম সম্পাদনা', 'Edit Inventory Item')
                  : tr(lang, 'নতুন ইনভেন্টরি আইটেম', 'New Inventory Item')}
              </h3>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'SKU / আইটেম কোড *', 'SKU / Code *')}</label>
                <input
                  required
                  value={iSku}
                  onChange={(e) => setISku(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'ক্যাটাগরি', 'Category')}</label>
                <select
                  value={iCategoryId}
                  onChange={(e) => setICategoryId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
                >
                  <option value="">{tr(lang, 'নির্বাচন করুন', 'Select category')}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameBn ? `${c.nameBn} (${c.name})` : c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'আইটেমের নাম (ইংরেজি) *', 'Item Name *')}</label>
                <input
                  required
                  value={iName}
                  onChange={(e) => setIName(e.target.value)}
                  placeholder="Sealing Wire"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'বাংলা নাম (ঐচ্ছিক)', 'Bengali Name')}</label>
                <input
                  value={iNameBn}
                  onChange={(e) => setINameBn(e.target.value)}
                  placeholder="সিলিং ওয়্যার"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {tr(lang, 'বেস ইউনিট *', 'Base Unit *')}
                  {editingItem?.hasTransactions && (
                    <span className="text-amber-600 ml-1">({tr(lang, 'লেনদেন আছে — লকড', 'Locked')})</span>
                  )}
                </label>
                <select
                  required
                  disabled={!!editingItem?.hasTransactions}
                  value={iBaseUnit}
                  onChange={(e) => setIBaseUnit(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm disabled:opacity-60"
                >
                  {units.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.code} — {u.nameBn || u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'বারকোড / QR কোড', 'Barcode / QR')}</label>
                <input
                  value={iBarcode}
                  onChange={(e) => setIBarcode(e.target.value)}
                  placeholder={iSku}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'সর্বনিম্ন স্টক', 'Min Stock')}</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={iMinStock}
                  onChange={(e) => setIMinStock(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr(lang, 'রিঅর্ডার লেভেল', 'Reorder Level')}</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={iReorder}
                  onChange={(e) => setIReorder(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            {/* Alternate Unit Conversions */}
            <div className="rounded-lg border border-[var(--border-subtle)] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  {tr(lang, 'বিকল্প ইউনিট রূপান্তর (যেমন: 1 BOX = 100 PCS)', 'Alternate Unit Conversions (e.g. 1 BOX = 100 PCS)')}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setIAltUnits([...iAltUnits, { unitCode: 'BOX', factorToBase: 10 }])
                  }
                  className="text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] cursor-pointer"
                >
                  + {tr(lang, 'যুক্ত করুন', 'Add')}
                </button>
              </div>
              {iAltUnits.map((conv, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs">
                  <span>1</span>
                  <select
                    value={conv.unitCode}
                    onChange={(e) => {
                      const next = [...iAltUnits];
                      next[idx].unitCode = e.target.value;
                      setIAltUnits(next);
                    }}
                    className="rounded border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2 py-1"
                  >
                    {units
                      .filter((u) => u.code !== iBaseUnit)
                      .map((u) => (
                        <option key={u.code} value={u.code}>{u.code}</option>
                      ))}
                  </select>
                  <span>=</span>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    value={conv.factorToBase}
                    onChange={(e) => {
                      const next = [...iAltUnits];
                      next[idx].factorToBase = Number(e.target.value);
                      setIAltUnits(next);
                    }}
                    className="w-24 rounded border border-[var(--border-subtle)] bg-transparent px-2 py-1 tabular-nums"
                  />
                  <span className="font-mono font-semibold">{iBaseUnit}</span>
                  <button
                    type="button"
                    onClick={() => setIAltUnits(iAltUnits.filter((_, i) => i !== idx))}
                    className="text-rose-600 ml-auto cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={iReturnable}
                onChange={(e) => setIReturnable(e.target.checked)}
              />
              {tr(lang, 'ফেরতযোগ্য সরঞ্জাম (Returnable Item)', 'Returnable Item (track outstanding returns)')}
            </label>

            <textarea
              value={iDesc}
              onChange={(e) => setIDesc(e.target.value)}
              rows={2}
              placeholder={tr(lang, 'বিবরণ / নোট (ঐচ্ছিক)', 'Description / notes')}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
              >
                {tr(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-lg bg-[#064E3B] text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-60"
              >
                {tr(lang, 'সংরক্ষণ করুন', 'Save Item')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
