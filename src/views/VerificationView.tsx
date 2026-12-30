import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ClipboardCheck, CheckCircle2, XCircle } from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, MasterType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  buildBalanceId,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  makeSafeId,
  normalizeCompanyId,
  scaleQty,
  unscaleQty,
} from '../utils/units';
import { approveVerificationAdjustment, logAudit } from '../services/inventoryEngine';
import { CompanyPicker } from '../components/CompanyPicker';

export const VerificationView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    entryDefaultCompany,
    items,
    masterData,
    stockBalances,
    verifications,
    showToast,
  } = useERP();
  const canPost = canPerform(profile?.role, 'staff');
  const isAdmin = canPerform(profile?.role, 'admin');

  const locations = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive),
    [masterData]
  );
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const balMap = useMemo(() => {
    const m = new Map<string, number>();
    stockBalances.forEach((b) => m.set(b.id, b.usableScaled || 0));
    return m;
  }, [stockBalances]);

  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [date, setDate] = useState(getDhakaNow().date);
  const [itemId, setItemId] = useState('');
  const [locationId, setLocationId] = useState(locations[0]?.id || 'wh_main');
  const [physicalQty, setPhysicalQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  const selectedItem = activeItems.find((i) => i.id === itemId);
  const systemScaled = selectedItem ? balMap.get(buildBalanceId(selectedItem.id, locationId, companyId)) || 0 : 0;
  const physicalScaled = scaleQty(Number(physicalQty) || 0);
  const diffScaled = physicalQty !== '' ? physicalScaled - systemScaled : 0;

  const visibleVerifications = useMemo(
    () =>
      verifications.filter(
        (v) => activeCompany === 'all' || normalizeCompanyId(v.companyId) === activeCompany
      ),
    [verifications, activeCompany]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost || !selectedItem) return;
    const loc = locations.find((l) => l.id === locationId);
    const co = getCompanyMeta(companyId);
    const id = makeSafeId('ver');
    setBusy(true);
    try {
      await setDoc(doc(db, 'verifications', id), {
        companyId: co.id,
        companyName: co.name,
        date,
        itemId: selectedItem.id,
        itemCode: selectedItem.sku,
        itemName: selectedItem.name,
        locationId,
        locationName: loc?.name || locationId,
        systemQtyScaled: systemScaled,
        physicalQtyScaled: physicalScaled,
        diffQtyScaled: physicalScaled - systemScaled,
        unit: selectedItem.baseUnitCode,
        reason: reason.trim().slice(0, 500),
        verifiedBy: profile.uid,
        verifiedByName: profile.fullName,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'VERIFICATION_SUBMITTED',
        entityType: 'verification',
        entityId: id,
        summary: `[${co.shortName}] ফিজিক্যাল গণনা জমা: ${selectedItem.name} (সিস্টেম: ${unscaleQty(systemScaled)}, বাস্তব: ${unscaleQty(physicalScaled)} ${selectedItem.baseUnitCode})`,
      });
      setPhysicalQty('');
      setReason('');
      showToast('success', tr(lang, 'গণনা জমা হয়েছে। অ্যাডমিন অনুমোদন করলে তবেই স্টক সমন্বয় হবে।', 'Count submitted. Stock updates only after Admin approval.'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {canPost && (
        <form onSubmit={(e) => void handleSubmit(e)} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 lg:p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
            <ClipboardCheck className="h-5 w-5 text-[#064E3B] dark:text-emerald-400" />
            <h2 className="text-base font-bold">
              {tr(lang, 'ফিজিক্যাল স্টক ভেরিফিকেশন (গণনা)', 'Physical Stock Verification')}
            </h2>
          </div>

          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            compact
            labelBn="কোন কোম্পানির স্টক গণনা করছেন? *"
            labelEn="Verifying stock for which company? *"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'তারিখ', 'Date')}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'গুদাম *', 'Location *')}</label>
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.nameBn || l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'আইটেম *', 'Item *')}</label>
              <select required value={itemId} onChange={(e) => setItemId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                <option value="">{tr(lang, 'আইটেম বেছে নিন', 'Select item')}</option>
                {activeItems.map((i) => <option key={i.id} value={i.id}>{i.nameBn || i.name} [{i.baseUnitCode}]</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'বাস্তব (ফিজিক্যাল) স্টক *', 'Physical Count *')}</label>
              <input type="number" step="any" min="0" required value={physicalQty} onChange={(e) => setPhysicalQty(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>

          {selectedItem && (
            <div className={`rounded-lg border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
              diffScaled !== 0
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-200'
                : 'border-[var(--border-subtle)] bg-slate-50 dark:bg-slate-900/40'
            }`}>
              <span>{tr(lang, 'সিস্টেম স্টক:', 'System:')} <strong className="font-mono">{formatQty(systemScaled, selectedItem.baseUnitCode, lang)}</strong></span>
              <span>{tr(lang, 'বাস্তব স্টক:', 'Physical:')} <strong className="font-mono">{physicalQty ? formatQty(physicalScaled, selectedItem.baseUnitCode, lang) : '—'}</strong></span>
              <span>{tr(lang, 'পার্থক্য:', 'Difference:')} <strong className="font-mono">{physicalQty ? `${diffScaled > 0 ? '+' : ''}${formatQty(diffScaled, selectedItem.baseUnitCode, lang)}` : '—'}</strong></span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center">
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr(lang, 'পার্থক্যের কারণ বা মন্তব্য', 'Reason for mismatch (if any)')} className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <button type="submit" disabled={busy || !selectedItem} className="rounded-lg bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-50">
              {tr(lang, 'ভেরিফিকেশন জমা দিন', 'Submit Count')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'ভেরিফিকেশন ইতিহাস ও সমন্বয় অনুমোদন', 'Verification History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম / গুদাম', 'Item / Store')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'সিস্টেম', 'System')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'বাস্তব', 'Physical')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পার্থক্য', 'Diff')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'অবস্থা', 'Status')}</th>
                {isAdmin && <th className="px-4 py-3 text-right font-medium">{tr(lang, 'অনুমোদন', 'Action')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleVerifications.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'কোনো ভেরিফিকেশন রেকর্ড নেই।', 'No verification records yet.')}</td></tr>
              ) : (
                visibleVerifications.map((v) => {
                  const co = getCompanyMeta(v.companyId);
                  return (
                    <tr key={v.id} className={v.diffQtyScaled !== 0 && v.status === 'pending' ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                      <td className="px-4 py-3 text-xs tabular-nums">{v.date}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{v.itemName}</div>
                        <div className="text-xs text-slate-500">
                          <span className={`font-semibold ${co.textClass}`}>
                            {lang === 'bn' ? co.shortNameBn : co.shortName}
                          </span>
                          {' · '}
                          {v.locationName} · {v.verifiedByName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatQty(v.systemQtyScaled, v.unit, lang)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold">{formatQty(v.physicalQtyScaled, v.unit, lang)}</td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-bold ${v.diffQtyScaled !== 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700'}`}>
                        {v.diffQtyScaled > 0 ? '+' : ''}{formatQty(v.diffQtyScaled, v.unit, lang)}
                      </td>
                    <td className="px-4 py-3 text-xs font-medium">{v.status}</td>
                    {isAdmin && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {v.status === 'pending' && profile && (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await approveVerificationAdjustment({ user: profile, verification: v, approve: true });
                                  showToast('success', tr(lang, 'অনুমোদিত ও স্টক সমন্বয় হয়েছে।', 'Approved & adjusted.'));
                                } catch (err) {
                                  showToast('error', getFriendlyBnError(err, lang));
                                }
                              }}
                              className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                              title={tr(lang, 'অনুমোদন ও সমন্বয়', 'Approve')}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await approveVerificationAdjustment({ user: profile, verification: v, approve: false });
                                  showToast('info', tr(lang, 'প্রত্যাখ্যান করা হয়েছে।', 'Rejected.'));
                                } catch (err) {
                                  showToast('error', getFriendlyBnError(err, lang));
                                }
                              }}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                              title={tr(lang, 'প্রত্যাখ্যান', 'Reject')}
                            >
                              <XCircle className="h-4 w-4" />
                            </button>
                          </div>
                        )}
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
    </div>
  );
};
