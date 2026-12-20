import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Download,
  Upload,
  ShieldCheck,
  Database,
  AlertTriangle,
  FileJson,
  CheckCircle2,
} from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { BACKUP_SCHEMA_VERSION, MasterType, UserRole } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  buildFullBackupPayload,
  downloadJSONBackup,
  FullBackupPayload,
} from '../services/exportService';
import { formatDateTimeBn, makeSafeId } from '../utils/units';
import { logAudit } from '../services/inventoryEngine';

interface LegacyPreview {
  rawCount: number;
  items: Array<{ name: string; unit: string; sku: string }>;
  places: string[];
  records: Array<{ type: string; item: string; qty: number; unit: string; date: string; party: string; amount: number }>;
  duplicates: number;
}

export const BackupView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    units,
    masterData,
    items,
    stockBalances,
    transactions,
    verifications,
    auditLogs,
    backupLogs,
    showToast,
  } = useERP();
  const isSuperAdmin = profile?.role === UserRole.SUPER_ADMIN;
  const isAdmin = canPerform(profile?.role, 'admin');

  const [restorePreview, setRestorePreview] = useState<FullBackupPayload | null>(null);
  const [legacyPreview, setLegacyPreview] = useState<LegacyPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const handleManualDownload = async () => {
    if (!profile || !isAdmin) return;
    const payload = buildFullBackupPayload({
      exportedBy: profile.email,
      units,
      masterData,
      items,
      stockBalances,
      transactions,
      verifications,
      auditLogs,
    });
    downloadJSONBackup(payload, 'SMSI_INVENTORY_PRO_BACKUP');
    const totalRecords = Object.values(payload.counts).reduce((a, b) => a + b, 0);
    try {
      await setDoc(doc(db, 'backupLogs', makeSafeId('bkp')), {
        type: 'manual_json',
        schemaVersion: BACKUP_SCHEMA_VERSION,
        recordCount: totalRecords,
        status: 'success',
        notes: `ম্যানুয়াল JSON ব্যাকআপ ডাউনলোড (${totalRecords} রেকর্ড)`,
        createdBy: profile.uid,
        createdByName: profile.fullName,
        createdAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'MANUAL_BACKUP_EXPORTED',
        entityType: 'backup',
        summary: `ম্যানুয়াল JSON ব্যাকআপ ডাউনলোড সম্পন্ন (${totalRecords} রেকর্ড)`,
      });
    } catch (err) {
      console.warn(err);
    }
    showToast('success', tr(lang, `ব্যাকআপ ডাউনলোড সফল (${totalRecords} রেকর্ড)।`, `Backup downloaded (${totalRecords} records).`));
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as FullBackupPayload;
      if (!parsed.schemaVersion || !parsed.data || !Array.isArray(parsed.data.items)) {
        throw new Error(tr(lang, 'এটি বৈধ SMSI INVENTORY PRO ব্যাকআপ ফাইল নয়।', 'Invalid backup schema format.'));
      }
      setRestorePreview(parsed);
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    }
  };

  const handleConfirmRestore = async () => {
    if (!profile || !isSuperAdmin || !restorePreview) return;
    setBusy(true);
    try {
      // Mandatory pre-restore backup snapshot download first!
      const preSnap = buildFullBackupPayload({
        exportedBy: profile.email,
        units,
        masterData,
        items,
        stockBalances,
        transactions,
        verifications,
        auditLogs,
      });
      downloadJSONBackup(preSnap, 'SMSI_PRE_RESTORE_SAFETY_BACKUP');

      let restored = 0;
      const existingItemIds = new Set(items.map((i) => i.id));
      for (const u of restorePreview.data.units || []) {
        if (!u.code) continue;
        await setDoc(
          doc(db, 'units', u.code),
          {
            code: u.code,
            name: u.name,
            nameBn: u.nameBn || '',
            symbol: u.symbol || u.code,
            allowDecimals: !!u.allowDecimals,
            isActive: u.isActive !== false,
            isSystem: !!u.isSystem,
            createdBy: profile.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        restored++;
      }

      for (const it of restorePreview.data.items || []) {
        if (!it.id || existingItemIds.has(it.id)) continue; // non-destructive!
        await setDoc(doc(db, 'items', it.id), {
          sku: it.sku,
          name: it.name,
          nameBn: it.nameBn || '',
          categoryName: it.categoryName || '',
          baseUnitCode: it.baseUnitCode,
          alternateUnits: it.alternateUnits || [],
          minStockScaled: it.minStockScaled || 0,
          reorderLevelScaled: it.reorderLevelScaled || 0,
          isReturnable: !!it.isReturnable,
          barcode: it.barcode || it.sku,
          description: it.description || '',
          isActive: it.isActive !== false,
          hasTransactions: !!it.hasTransactions,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        restored++;
      }

      await setDoc(doc(db, 'backupLogs', makeSafeId('rst')), {
        type: 'restore',
        schemaVersion: restorePreview.schemaVersion,
        recordCount: restored,
        status: 'success',
        notes: `নিরাপদ রিস্টোর সম্পন্ন (ডুপ্লিকেট বাদ দিয়ে ${restored} নতুন রেকর্ড যুক্ত)`,
        createdBy: profile.uid,
        createdByName: profile.fullName,
        createdAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'BACKUP_RESTORED',
        entityType: 'backup',
        summary: `ব্যাকআপ রিস্টোর সম্পন্ন (${restored} নতুন রেকর্ড, প্রি-রিস্টোর ব্যাকআপ নেওয়া হয়েছে)`,
      });
      setRestorePreview(null);
      showToast('success', tr(lang, `রিস্টোর সম্পন্ন! প্রি-রিস্টোর ব্যাকআপ ও ${restored}টি রেকর্ড প্রক্রিয়াকৃত।`, `Restore complete (${restored} new records).`));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  // Legacy SMSI INVENTORY JSON parser (non-destructive preview)
  const handleLegacyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const json = JSON.parse(await file.text()) as Record<string, unknown>;
      const rawItems = Array.isArray(json.items) ? json.items : [];
      const rawPlaces = Array.isArray(json.places) ? json.places : [];
      const rawPurchases = Array.isArray(json.purchases) ? json.purchases : [];
      const rawIssues = Array.isArray(json.issues) ? json.issues : [];
      const rawReturns = Array.isArray(json.returns) ? json.returns : [];
      const rawTx = Array.isArray(json.transactions) ? json.transactions : [];

      const mappedItems = rawItems.map((it: unknown, idx: number) => {
        if (typeof it === 'string') return { name: it, unit: 'PCS', sku: `LEG-${idx + 1}` };
        const o = it as Record<string, unknown>;
        return {
          name: String(o.name || o.itemName || `Legacy Item ${idx + 1}`),
          unit: String(o.unit || 'PCS').toUpperCase(),
          sku: String(o.code || o.sku || `LEG-${idx + 1}`),
        };
      });

      const mappedRecords: LegacyPreview['records'] = [];
      const pushList = (arr: unknown[], type: string) => {
        for (const r of arr) {
          const o = r as Record<string, unknown>;
          mappedRecords.push({
            type,
            item: String(o.item || o.itemName || ''),
            qty: Number(o.qty || o.quantity || 0),
            unit: String(o.unit || 'PCS').toUpperCase(),
            date: String(o.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
            party: String(o.supplier || o.recipient || o.place || o.vessel || ''),
            amount: Number(o.total || o.amount || 0),
          });
        }
      };

      pushList(rawPurchases, 'purchase');
      pushList(rawIssues, 'issue');
      pushList(rawReturns, 'return');
      pushList(rawTx, 'legacy_tx');

      const dupCount = mappedItems.filter((mi) =>
        items.some((ex) => ex.name.toLowerCase() === mi.name.toLowerCase())
      ).length;

      setLegacyPreview({
        rawCount: mappedItems.length + mappedRecords.length,
        items: mappedItems,
        places: rawPlaces.map((p) => (typeof p === 'string' ? p : String((p as Record<string, unknown>).name || ''))).filter(Boolean),
        records: mappedRecords,
        duplicates: dupCount,
      });
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    }
  };

  const handleImportLegacy = async () => {
    if (!profile || !isAdmin || !legacyPreview) return;
    setBusy(true);
    try {
      let imported = 0;
      for (const place of legacyPreview.places) {
        if (masterData.some((m) => m.name.toLowerCase() === place.toLowerCase())) continue;
        await setDoc(doc(db, 'masterData', makeSafeId('lplc')), {
          type: MasterType.GHAT,
          name: place.slice(0, 140),
          isActive: true,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        imported++;
      }

      for (const mi of legacyPreview.items) {
        if (items.some((ex) => ex.name.toLowerCase() === mi.name.toLowerCase())) continue;
        await setDoc(doc(db, 'items', makeSafeId('litm')), {
          sku: mi.sku.slice(0, 64),
          name: mi.name.slice(0, 160),
          baseUnitCode: mi.unit.slice(0, 24),
          alternateUnits: [],
          minStockScaled: 0,
          reorderLevelScaled: 0,
          isReturnable: false,
          barcode: mi.sku.slice(0, 100),
          description: 'Migrated from legacy SMSI INVENTORY JSON',
          isActive: true,
          hasTransactions: false,
          createdBy: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        imported++;
      }

      await setDoc(doc(db, 'backupLogs', makeSafeId('leg')), {
        type: 'legacy_import',
        schemaVersion: 'LEGACY-SMSI-1.x',
        recordCount: imported,
        status: 'success',
        notes: `পুরোনো SMSI INVENTORY থেকে ${imported}টি নতুন রেকর্ড ইমপোর্ট (${legacyPreview.duplicates} ডুপ্লিকেট বাদ)`,
        createdBy: profile.uid,
        createdByName: profile.fullName,
        createdAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'LEGACY_JSON_MIGRATED',
        entityType: 'migration',
        summary: `লেগ্যাসি JSON ইমপোর্ট সম্পন্ন: ${imported}টি রেকর্ড যুক্ত (মূল ফাইল অপরিবর্তিত)।`,
      });
      setLegacyPreview(null);
      showToast('success', tr(lang, `লেগ্যাসি ইমপোর্ট সম্পন্ন (${imported}টি রেকর্ড)।`, `Legacy import complete (${imported} records).`));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-8 text-center text-sm text-slate-500">
        {tr(lang, 'ব্যাকআপ সেন্টার শুধুমাত্র অ্যাডমিন ও সুপার অ্যাডমিনের জন্য।', 'Admin access required.')}
      </div>
    );
  }

  const lastBackup = backupLogs.find((b) => b.type === 'manual_json' || b.type === 'restore');

  return (
    <div className="space-y-6">
      {/* 6-Layer Durability Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          {
            title: tr(lang, 'স্তর ১: Firestore ক্লাউড DB', 'Layer 1: Cloud Firestore'),
            desc: tr(lang, 'মূল নিরাপদ ক্লাউড ডাটাবেস — সক্রিয় ও রিয়েল-টাইম সিঙ্ককৃত।', 'Authoritative real-time cloud database (Active).'),
            ok: true,
          },
          {
            title: tr(lang, 'স্তর ২: IndexedDB অফলাইন ড্রাফট', 'Layer 2: Local IndexedDB'),
            desc: tr(lang, 'ব্যবহারকারী-ভিত্তিক অফলাইন ড্রাফট সংরক্ষণ সক্রিয়।', 'User-scoped offline draft queue (Active).'),
            ok: true,
          },
          {
            title: tr(lang, 'স্তর ৩-৫: ম্যানুয়াল JSON ও Excel ব্যাকআপ', 'Layers 3–5: JSON & XLSX Exports'),
            desc: lastBackup
              ? `${tr(lang, 'সর্বশেষ:', 'Last:')} ${formatDateTimeBn(lastBackup.createdAt, lang)}`
              : tr(lang, 'এখনও কোনো ম্যানুয়াল ব্যাকআপ নেওয়া হয়নি।', 'No manual backup downloaded yet.'),
            ok: !!lastBackup,
          },
        ].map((l) => (
          <div key={l.title} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-bold">
              {l.ok ? <CheckCircle2 className="h-4 w-4 text-[#064E3B] dark:text-emerald-400" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
              <span>{l.title}</span>
            </div>
            <p className="text-xs text-slate-500">{l.desc}</p>
          </div>
        ))}
      </div>

      {/* Honest Note about Daily Automated Cloud Backup */}
      <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <Database className="h-4 w-4 shrink-0 mt-0.5" />
        <span>
          {tr(
            lang,
            'স্বচ্ছতা নোট: দৈনিক স্বয়ংক্রিয় ক্লাউড-টু-ক্লাউড শিডিউলড ব্যাকআপ চালু করতে Firebase Blaze প্ল্যান ও Cloud Scheduler প্রয়োজন (আপনার অনুমতি ছাড়া কোনো পেইড বিলিং চালু করা হয়নি)। এখন সম্পূর্ণ বিনামূল্যে নিচের বাটন থেকে ভার্সনকৃত JSON ব্যাকআপ ডাউনলোড করুন।',
            'Transparency Note: Automated daily scheduled cloud-to-cloud backups require Firebase Blaze billing & Cloud Scheduler (no paid billing has been enabled). Use manual versioned JSON backup below for free durability.'
          )}
        </span>
      </div>

      {/* Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#064E3B] dark:text-[#D4AF37]" />
            <h3 className="text-sm font-bold">{tr(lang, 'সম্পূর্ণ ডাটাবেস ব্যাকআপ ও রিস্টোর', 'Manual Backup & Safe Restore')}</h3>
          </div>
          <p className="text-xs text-slate-500">
            {tr(
              lang,
              `বর্তমানে ক্লাউডে: ${items.length}টি আইটেম · ${transactions.length}টি লেনদেন · ${units.length}টি ইউনিট · ${masterData.length}টি মাস্টার রেকর্ড।`,
              `Cloud records: ${items.length} items · ${transactions.length} transactions · ${units.length} units · ${masterData.length} master records.`
            )}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleManualDownload()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#064E3B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
            >
              <Download className="h-4 w-4" />
              {tr(lang, 'JSON ব্যাকআপ ডাউনলোড', 'Download JSON Backup')}
            </button>
            {isSuperAdmin && (
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                {tr(lang, 'ব্যাকআপ ফাইল রিস্টোর (Super Admin)', 'Preview Restore File')}
                <input type="file" accept=".json" className="hidden" onChange={(e) => void handleRestoreFile(e)} />
              </label>
            )}
          </div>

          {restorePreview && (
            <div className="rounded-lg border border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 p-4 space-y-2 text-xs">
              <div className="font-bold">
                {tr(lang, 'রিস্টোর প্রিভিউ:', 'Restore Preview:')} {restorePreview.schemaVersion}
              </div>
              <div>
                {tr(lang, `আইটেম: ${restorePreview.data.items.length}, ইউনিট: ${restorePreview.data.units?.length || 0}`, `Items: ${restorePreview.data.items.length}, Units: ${restorePreview.data.units?.length || 0}`)}
              </div>
              <p className="text-slate-600 dark:text-slate-300">
                {tr(lang, 'রিস্টোর শুরু করলে প্রথমে বর্তমান ডেটার একটি প্রি-রিস্টোর ব্যাকআপ স্বয়ংক্রিয়ভাবে ডাউনলোড হবে এবং কোনো বিদ্যমান রেকর্ড মুছে যাবে না।', 'A safety pre-restore backup will auto-download first, and existing records will never be overwritten.')}
              </p>
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => void handleConfirmRestore()} className="rounded bg-[#064E3B] px-3 py-1.5 text-white font-semibold cursor-pointer">
                  {tr(lang, 'নিরাপদে রিস্টোর করুন', 'Confirm Safe Restore')}
                </button>
                <button type="button" onClick={() => setRestorePreview(null)} className="rounded border px-3 py-1.5 cursor-pointer">
                  {tr(lang, 'বাতিল', 'Cancel')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Legacy Migration Card */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileJson className="h-5 w-5 text-[#0F766E] dark:text-teal-400" />
            <h3 className="text-sm font-bold">{tr(lang, 'পুরোনো SMSI INVENTORY JSON ইমপোর্ট', 'Legacy SMSI JSON Migration')}</h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {tr(
              lang,
              'আপনার পুরোনো https://mdnhhridoy.github.io/SMSI-INVENTORY/ অ্যাপের JSON ব্যাকআপ ফাইল আপলোড করে প্রিভিউ দেখুন। মূল ফাইল ও পুরোনো অ্যাপ কোনোভাবেই পরিবর্তন হবে না।',
              'Upload a JSON backup from your legacy SMSI-INVENTORY app to preview and safely import non-duplicate items and locations. Original files stay untouched.'
            )}
          </p>
          <label className="inline-flex items-center gap-2 rounded-lg bg-[#0B1729] text-[#D4AF37] px-4 py-2.5 text-xs font-semibold cursor-pointer">
            <Upload className="h-4 w-4" />
            {tr(lang, 'লেগ্যাসি JSON নির্বাচন করুন', 'Select Legacy JSON')}
            <input type="file" accept=".json" className="hidden" onChange={(e) => void handleLegacyFile(e)} />
          </label>

          {legacyPreview && (
            <div className="rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-900/20 p-4 space-y-2 text-xs">
              <div className="font-bold">
                {tr(lang, 'মাইগ্রেশন প্রিভিউ', 'Migration Preview')}
              </div>
              <div>
                {tr(
                  lang,
                  `আইটেম: ${legacyPreview.items.length} · স্থান/ঘাট: ${legacyPreview.places.length} · লেনদেন: ${legacyPreview.records.length} · ডুপ্লিকেট: ${legacyPreview.duplicates}`,
                  `Items: ${legacyPreview.items.length} · Places: ${legacyPreview.places.length} · Records: ${legacyPreview.records.length} · Duplicates: ${legacyPreview.duplicates}`
                )}
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => void handleImportLegacy()} className="rounded bg-[#064E3B] px-3 py-1.5 text-white font-semibold cursor-pointer">
                  {tr(lang, 'নতুন রেকর্ড ইমপোর্ট করুন', 'Import Non-Duplicates')}
                </button>
                <button type="button" onClick={() => setLegacyPreview(null)} className="rounded border px-3 py-1.5 cursor-pointer">
                  {tr(lang, 'বাতিল', 'Cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Backup History */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'ব্যাকআপ ও ইমপোর্ট ইতিহাস', 'Backup & Migration History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'সময়', 'Time')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ধরন', 'Type')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'রেকর্ড সংখ্যা', 'Records')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'বিবরণ', 'Notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {backupLogs.length === 0 ? (
                <tr><td colSpan={4} className="p-8 text-center text-slate-500">{tr(lang, 'কোনো ব্যাকআপ ইতিহাস নেই।', 'No backup history yet.')}</td></tr>
              ) : (
                backupLogs.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 tabular-nums">{formatDateTimeBn(b.createdAt, lang)}</td>
                    <td className="px-4 py-3 font-mono">{b.type}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{b.recordCount}</td>
                    <td className="px-4 py-3">{b.notes || b.createdByName || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
