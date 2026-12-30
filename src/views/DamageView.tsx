import React, { useMemo, useState } from 'react';
import { AlertOctagon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, MasterType, TxType } from '../types/erp';
import { canPerform, tr, TX_TYPE_LABELS } from '../i18n/translations';
import {
  buildBalanceId,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  makeSafeId,
  normalizeCompanyId,
  unscaleQty,
} from '../utils/units';
import { postLossOrDamage } from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';
import { CompanyPicker } from '../components/CompanyPicker';

const LOSS_TYPES: Array<TxType.DAMAGE | TxType.LOST | TxType.UNUSABLE | TxType.CONSUMED | TxType.WRITE_OFF> = [
  TxType.DAMAGE,
  TxType.LOST,
  TxType.UNUSABLE,
  TxType.CONSUMED,
  TxType.WRITE_OFF,
];

export const DamageView: React.FC = () => {
  const { profile } = useAuth();
  const {
    lang,
    activeCompany,
    entryDefaultCompany,
    items,
    masterData,
    stockBalances,
    transactions,
    showToast,
  } = useERP();
  const canPost = canPerform(profile?.role, 'staff');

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

  const now = getDhakaNow();
  const [txId, setTxId] = useState(() => makeSafeId('dmg'));
  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [type, setType] = useState<TxType.DAMAGE | TxType.LOST | TxType.UNUSABLE | TxType.CONSUMED | TxType.WRITE_OFF>(TxType.DAMAGE);
  const [itemId, setItemId] = useState('');
  const [locationId, setLocationId] = useState(locations[0]?.id || 'wh_main');
  const [qty, setQty] = useState('');
  const [responsible, setResponsible] = useState('');
  const [reason, setReason] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [date, setDate] = useState(now.date);
  const [filterType, setFilterType] = useState<string>('all');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  const selectedItem = activeItems.find((i) => i.id === itemId);
  const avail = selectedItem ? balMap.get(buildBalanceId(selectedItem.id, locationId, companyId)) || 0 : 0;

  const history = useMemo(() => {
    return transactions.filter((t) => {
      if (!LOSS_TYPES.includes(t.type as typeof LOSS_TYPES[number])) return false;
      if (filterType !== 'all' && t.type !== filterType) return false;
      if (activeCompany !== 'all' && normalizeCompanyId(t.companyId) !== activeCompany) return false;
      return true;
    });
  }, [transactions, filterType, activeCompany]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost || !selectedItem) return;
    const loc = locations.find((l) => l.id === locationId);
    setBusy(true);
    try {
      await postLossOrDamage({
        user: profile,
        txId,
        companyId,
        date,
        time: now.time,
        type,
        item: selectedItem,
        qty: Number(qty),
        locationId,
        locationName: loc?.name || locationId,
        recipientName: responsible.trim(),
        purpose: reason.trim(),
        attachmentUrl: attachmentUrl.trim(),
      });
      setTxId(makeSafeId('dmg'));
      setQty('');
      setReason('');
      setResponsible('');
      setAttachmentUrl('');
      showToast('success', tr(lang, 'রেকর্ডটি সংরক্ষিত হয়েছে ও ব্যবহারযোগ্য স্টক হালনাগাদ হয়েছে।', 'Recorded and usable stock updated.'));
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
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 lg:p-6 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
            <AlertOctagon className="h-5 w-5 text-rose-600 dark:text-rose-400" />
            <h2 className="text-base font-bold">
              {tr(lang, 'ক্ষতিগ্রস্ত / হারানো / ব্যবহৃত মালামাল রেকর্ড', 'Damage / Lost / Consumed Record')}
            </h2>
          </div>

          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            compact
            labelBn="কোন কোম্পানির মালামাল? *"
            labelEn="Which company? *"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'ক্যাটাগরি / ধরন *', 'Type *')}</label>
              <select value={type} onChange={(e) => setType(e.target.value as typeof type)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                {LOSS_TYPES.map((lt) => (
                  <option key={lt} value={lt}>{TX_TYPE_LABELS[lt][lang]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'আইটেম *', 'Item *')}</label>
              <select required value={itemId} onChange={(e) => setItemId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                <option value="">{tr(lang, 'বেছে নিন', 'Select item')}</option>
                {activeItems.map((i) => <option key={i.id} value={i.id}>{i.nameBn || i.name} [{i.baseUnitCode}]</option>)}
              </select>
              {selectedItem && (
                <div className="mt-1 text-xs font-mono text-slate-500">
                  {tr(lang, 'মজুদ:', 'Usable:')} {formatQty(avail, selectedItem.baseUnitCode, lang)}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'গুদাম *', 'Location *')}</label>
              <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.nameBn || l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'পরিমাণ *', 'Qty *')}</label>
              <input type="number" step="any" min="0.0001" max={selectedItem ? unscaleQty(avail) : undefined} required value={qty} onChange={(e) => setQty(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'তারিখ', 'Date')}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'দায়িত্বপ্রাপ্ত ব্যক্তি (যদি থাকে)', 'Person Responsible')}</label>
              <input value={responsible} onChange={(e) => setResponsible(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{tr(lang, 'কারণ *', 'Reason *')}</label>
              <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr(lang, 'বিস্তারিত কারণ লিখুন', 'Describe reason')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'ছবি / প্রমাণের লিংক', 'Photo / Document URL')}</label>
              <input value={attachmentUrl} onChange={(e) => setAttachmentUrl(e.target.value)} placeholder="https://..." className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button type="submit" disabled={busy} className="rounded-lg bg-rose-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 cursor-pointer disabled:opacity-50">
              {busy ? tr(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...') : tr(lang, 'রেকর্ড সংরক্ষণ করুন', 'Record Entry')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">{tr(lang, 'ক্ষতিগ্রস্ত ও হারানো রিপোর্ট', 'Damage & Lost Log')}</h3>
          <div className="flex items-center gap-1 overflow-x-auto">
            {['all', ...LOSS_TYPES].map((ft) => (
              <button
                key={ft}
                type="button"
                onClick={() => setFilterType(ft)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  filterType === ft ? 'bg-[#064E3B] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {ft === 'all' ? tr(lang, 'সব', 'All') : TX_TYPE_LABELS[ft as TxType][lang]}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ধরন', 'Type')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কারণ', 'Reason')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {history.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'কোনো রেকর্ড নেই।', 'No entries yet.')}</td></tr>
              ) : (
                history.map((t) => {
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 text-xs tabular-nums">{t.date}</td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${co.textClass}`}>
                        {lang === 'bn' ? co.shortNameBn : co.shortName}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{TX_TYPE_LABELS[t.type][lang]}</td>
                      <td className="px-4 py-3 font-medium">{t.itemName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{t.purpose || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        {formatQty(t.qtyScaled, t.unit, lang)}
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
