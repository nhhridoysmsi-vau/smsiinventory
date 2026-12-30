import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { MasterType, TxStatus, TxType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import { formatQty, getCompanyMeta, getDhakaNow, makeSafeId, normalizeCompanyId, unscaleQty } from '../utils/units';
import { postMaterialReturn } from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';

export const ReturnView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, activeCompany, items, masterData, transactions, routeParam, showToast } = useERP();
  const canPost = canPerform(profile?.role, 'staff');

  const warehouses = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.WAREHOUSE || m.type === MasterType.OFFICE) && m.isActive),
    [masterData]
  );

  // Only posted/non-reversed issues with remaining returnable qty
  const openIssues = useMemo(() => {
    return transactions.filter(
      (t) =>
        t.type === TxType.ISSUE &&
        t.status !== TxStatus.REVERSED &&
        (t.returnedQtyScaled || 0) < t.qtyScaled &&
        (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
    );
  }, [transactions, activeCompany]);

  const returnHistory = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === TxType.RETURN &&
            (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
        )
        .slice(0, 50),
    [transactions, activeCompany]
  );

  const now = getDhakaNow();
  const [txId, setTxId] = useState(() => makeSafeId('ret'));
  const [issueId, setIssueId] = useState(routeParam || '');
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [qty, setQty] = useState('');
  const [condition, setCondition] = useState<'good' | 'used' | 'damaged' | 'unusable'>('good');
  const [destLocationId, setDestLocationId] = useState(warehouses[0]?.id || 'wh_main');
  const [returnedBy, setReturnedBy] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedIssue = openIssues.find((t) => t.id === issueId);
  const remainingScaled = selectedIssue
    ? selectedIssue.qtyScaled - (selectedIssue.returnedQtyScaled || 0)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost || !selectedIssue) return;
    const item = items.find((i) => i.id === selectedIssue.itemId);
    if (!item) {
      showToast('error', tr(lang, 'আইটেম পাওয়া যায়নি।', 'Item record not found.'));
      return;
    }
    const qtyNum = Number(qty);
    if (qtyNum <= 0 || qtyNum > unscaleQty(remainingScaled) + 1e-9) {
      showToast(
        'error',
        tr(
          lang,
          `সর্বোচ্চ ${unscaleQty(remainingScaled)} ${selectedIssue.unit} রিটার্ন করা যাবে।`,
          `Maximum returnable quantity is ${unscaleQty(remainingScaled)} ${selectedIssue.unit}.`
        )
      );
      return;
    }

    const loc = warehouses.find((w) => w.id === destLocationId);
    setBusy(true);
    try {
      await postMaterialReturn({
        user: profile,
        txId,
        date,
        time,
        issueTx: selectedIssue,
        item,
        qty: qtyNum,
        condition,
        destLocationId,
        destLocationName: loc?.name || selectedIssue.sourceLocationName || 'Main Store',
        returnedBy: returnedBy.trim() || selectedIssue.recipientName || profile.fullName,
        notes: notes.trim(),
      });
      setTxId(makeSafeId('ret'));
      setIssueId('');
      setQty('');
      setReturnedBy('');
      setNotes('');
      showToast(
        'success',
        condition === 'good' || condition === 'used'
          ? tr(lang, 'রিটার্ন সফলভাবে ব্যবহারযোগ্য স্টকে যুক্ত হয়েছে।', 'Return added to usable stock.')
          : tr(lang, 'ক্ষতিগ্রস্ত রিটার্ন আলাদা ড্যামেজ স্টকে যুক্ত হয়েছে।', 'Damaged return routed to damaged stock.')
      );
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
            <RotateCcw className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-bold">
              {tr(lang, 'মালামাল রিটার্ন এন্ট্রি (মূল ইস্যু চালানের সাথে যুক্ত)', 'Material Return (Linked to Original Issue)')}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{tr(lang, 'মূল ইস্যু চালান নির্বাচন করুন *', 'Original Issue Challan *')}</label>
              <select
                required
                value={issueId}
                onChange={(e) => {
                  const id = e.target.value;
                  setIssueId(id);
                  const f = openIssues.find((t) => t.id === id);
                  if (f) {
                    setReturnedBy(f.recipientName || '');
                    if (f.sourceLocationId) setDestLocationId(f.sourceLocationId);
                  }
                }}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
              >
                <option value="">{tr(lang, 'ইস্যু চালান বেছে নিন...', 'Select an issue challan...')}</option>
                {openIssues.map((t) => {
                  const rem = t.qtyScaled - (t.returnedQtyScaled || 0);
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <option key={t.id} value={t.id}>
                      [{co.code}] {t.challanNo || t.txNumber} — {t.itemName} (বাকি: {unscaleQty(rem)} {t.unit}) · {t.recipientName || ''}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'রিটার্ন তারিখ *', 'Return Date *')}</label>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>

            {selectedIssue && (
              <div className="sm:col-span-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-[var(--border-subtle)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className={`font-bold ${getCompanyMeta(selectedIssue.companyId).textClass}`}>
                    {getCompanyMeta(selectedIssue.companyId).name}
                  </span>
                  {' · '}
                  <strong>{selectedIssue.itemName}</strong> · {selectedIssue.vesselName || '—'} · {selectedIssue.ghatName || '—'}
                </div>
                <div className="font-mono tabular-nums">
                  {tr(lang, 'ইস্যুকৃত:', 'Issued:')} {formatQty(selectedIssue.qtyScaled, selectedIssue.unit, lang)} ·{' '}
                  <strong className="text-[#064E3B] dark:text-[#D4AF37]">
                    {tr(lang, 'বাকি (সর্বোচ্চ রিটার্ন):', 'Outstanding:')} {formatQty(remainingScaled, selectedIssue.unit, lang)}
                  </strong>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">
                {tr(lang, 'রিটার্ন পরিমাণ *', 'Return Qty *')} {selectedIssue ? `(${selectedIssue.unit})` : ''}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                max={selectedIssue ? unscaleQty(remainingScaled) : undefined}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'মালামালের অবস্থা *', 'Item Condition *')}</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as 'good' | 'used' | 'damaged' | 'unusable')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
              >
                <option value="good">{tr(lang, 'ভালো (ব্যবহারযোগ্য স্টকে যাবে)', 'Good (Usable Stock)')}</option>
                <option value="used">{tr(lang, 'ব্যবহৃত (ব্যবহারযোগ্য স্টকে যাবে)', 'Used (Usable Stock)')}</option>
                <option value="damaged">{tr(lang, 'ক্ষতিগ্রস্ত (আলাদা ড্যামেজ স্টক)', 'Damaged (Damaged Bucket)')}</option>
                <option value="unusable">{tr(lang, 'অব্যবহারযোগ্য (আলাদা ড্যামেজ স্টক)', 'Unusable (Damaged Bucket)')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'রিটার্ন গুদাম *', 'Destination Store *')}</label>
              <select
                value={destLocationId}
                onChange={(e) => setDestLocationId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.nameBn || w.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'ফেরত প্রদানকারী', 'Returned By')}</label>
              <input value={returnedBy} onChange={(e) => setReturnedBy(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'সময়', 'Time')}</label>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'মন্তব্য', 'Notes')}</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={busy || !selectedIssue}
              className="rounded-lg bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-50"
            >
              {busy ? tr(lang, 'সংরক্ষণ হচ্ছে...', 'Saving...') : tr(lang, 'রিটার্ন সম্পন্ন করুন', 'Post Return')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'রিটার্ন ইতিহাস', 'Return History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'রেফারেন্স / চালান', 'Ref Challan')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'অবস্থা', 'Condition')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {returnHistory.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'কোনো রিটার্ন রেকর্ড নেই।', 'No return records yet.')}</td></tr>
              ) : (
                returnHistory.map((t) => {
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 text-xs tabular-nums">{t.date}</td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${co.textClass}`}>
                        {lang === 'bn' ? co.shortNameBn : co.shortName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{t.txNumber} · {t.challanNo || '—'}</td>
                      <td className="px-4 py-3 font-medium">{t.itemName}</td>
                      <td className="px-4 py-3 text-xs">{t.condition || 'good'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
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
