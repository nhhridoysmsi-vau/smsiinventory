import React, { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, MasterType, TxType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  buildBalanceId,
  formatQty,
  getCompanyMeta,
  getDhakaNow,
  makeSafeId,
  normalizeCompanyId,
  unscaleQty,
} from '../utils/units';
import { postStockTransfer } from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';
import { CompanyPicker } from '../components/CompanyPicker';

export const TransferView: React.FC = () => {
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
  const [txId, setTxId] = useState(() => makeSafeId('trf'));
  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [itemId, setItemId] = useState('');
  const [sourceId, setSourceId] = useState(locations[0]?.id || 'wh_main');
  const [destId, setDestId] = useState(locations[1]?.id || 'wh_ctg');
  const [qty, setQty] = useState('');
  const [receiverAck, setReceiverAck] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  const selectedItem = activeItems.find((i) => i.id === itemId);
  const srcAvail = selectedItem ? balMap.get(buildBalanceId(selectedItem.id, sourceId, companyId)) || 0 : 0;
  const dstAvail = selectedItem ? balMap.get(buildBalanceId(selectedItem.id, destId, companyId)) || 0 : 0;

  const history = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === TxType.TRANSFER &&
            (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
        )
        .slice(0, 40),
    [transactions, activeCompany]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost || !selectedItem) return;
    const qtyNum = Number(qty);
    if (qtyNum <= 0) return;
    const src = locations.find((l) => l.id === sourceId);
    const dst = locations.find((l) => l.id === destId);

    setBusy(true);
    try {
      await postStockTransfer({
        user: profile,
        txId,
        companyId,
        date,
        time,
        item: selectedItem,
        qty: qtyNum,
        enteredUnit: selectedItem.baseUnitCode,
        sourceLocationId: sourceId,
        sourceLocationName: src?.name || sourceId,
        destLocationId: destId,
        destLocationName: dst?.name || destId,
        receiverAck: receiverAck.trim(),
        notes: notes.trim(),
      });
      setTxId(makeSafeId('trf'));
      setQty('');
      setNotes('');
      setReceiverAck('');
      showToast('success', tr(lang, 'স্টক ট্রান্সফার অ্যাটমিকভাবে সম্পন্ন হয়েছে!', 'Atomic stock transfer completed!'));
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
            <ArrowLeftRight className="h-5 w-5 text-[#0F766E] dark:text-teal-400" />
            <h2 className="text-base font-bold">
              {tr(lang, 'গুদাম / লোকেশন স্টক ট্রান্সফার', 'Atomic Stock Transfer')}
            </h2>
          </div>

          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            compact
            labelBn="কোন কোম্পানির স্টক ট্রান্সফার করছেন? *"
            labelEn="Transferring stock for which company? *"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block text-xs font-medium mb-1">{tr(lang, 'আইটেম *', 'Item *')}</label>
              <select required value={itemId} onChange={(e) => setItemId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                <option value="">{tr(lang, 'আইটেম বেছে নিন', 'Select item')}</option>
                {activeItems.map((i) => (
                  <option key={i.id} value={i.id}>{i.nameBn || i.name} [{i.baseUnitCode}]</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'উৎস গুদাম *', 'From Location *')}</label>
              <select required value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.nameBn || l.name}</option>)}
              </select>
              {selectedItem && (
                <div className="mt-1 text-xs font-mono text-slate-500">
                  {tr(lang, 'বর্তমান স্টক:', 'Stock:')} {formatQty(srcAvail, selectedItem.baseUnitCode, lang)}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'গন্তব্য গুদাম *', 'To Location *')}</label>
              <select required value={destId} onChange={(e) => setDestId(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-3 py-2 text-sm">
                {locations.map((l) => <option key={l.id} value={l.id}>{l.nameBn || l.name}</option>)}
              </select>
              {selectedItem && (
                <div className="mt-1 text-xs font-mono text-slate-500">
                  {tr(lang, 'বর্তমান স্টক:', 'Stock:')} {formatQty(dstAvail, selectedItem.baseUnitCode, lang)}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {tr(lang, 'ট্রান্সফার পরিমাণ *', 'Transfer Qty *')} {selectedItem ? `(${selectedItem.baseUnitCode})` : ''}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                max={selectedItem ? unscaleQty(srcAvail) : undefined}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'তারিখ', 'Date')}</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'গ্রহণকারী', 'Received By')}</label>
              <input value={receiverAck} onChange={(e) => setReceiverAck(e.target.value)} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between pt-2">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr(lang, 'মন্তব্য', 'Notes')} className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <button
              type="submit"
              disabled={busy || !selectedItem || sourceId === destId}
              className="rounded-lg bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-50"
            >
              {busy ? tr(lang, 'ট্রান্সফার হচ্ছে...', 'Transferring...') : tr(lang, 'ট্রান্সফার সম্পন্ন করুন', 'Execute Transfer')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'ট্রান্সফার ইতিহাস', 'Transfer History')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'উৎস → গন্তব্য', 'From → To')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {history.length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'কোনো ট্রান্সফার নেই।', 'No transfers yet.')}</td></tr>
              ) : (
                history.map((t) => {
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 text-xs tabular-nums">{t.date}</td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${co.textClass}`}>
                        {lang === 'bn' ? co.shortNameBn : co.shortName}
                      </td>
                      <td className="px-4 py-3 font-medium">{t.itemName}</td>
                      <td className="px-4 py-3 text-xs">{t.sourceLocationName} → {t.destLocationName}</td>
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
