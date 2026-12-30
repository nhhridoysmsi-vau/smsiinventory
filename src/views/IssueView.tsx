import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Plus, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { CompanyId, InventoryTransaction, MasterType, TxType } from '../types/erp';
import { canPerform, tr } from '../i18n/translations';
import {
  buildBalanceId,
  formatQty,
  getCompanyMeta,
  getConversionFactor,
  getDhakaNow,
  makeSafeId,
  makeTxNumber,
  normalizeCompanyId,
  scaleQty,
  unscaleQty,
  validateUnitDecimal,
} from '../utils/units';
import { postIssueBatch } from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';
import { PrintChallanModal } from '../components/PrintChallanModal';
import { CompanyPicker } from '../components/CompanyPicker';

interface IssueLine {
  itemId: string;
  enteredUnit: string;
  qty: string;
}

export const IssueView: React.FC = () => {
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
    routeParam,
    showToast,
  } = useERP();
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

  const vessels = useMemo(() => masterData.filter((m) => m.type === MasterType.VESSEL && m.isActive), [masterData]);
  const ghats = useMemo(() => masterData.filter((m) => m.type === MasterType.GHAT && m.isActive), [masterData]);
  const departments = useMemo(() => masterData.filter((m) => m.type === MasterType.DEPARTMENT && m.isActive), [masterData]);
  const recipients = useMemo(
    () => masterData.filter((m) => (m.type === MasterType.EMPLOYEE || m.type === MasterType.RECIPIENT) && m.isActive),
    [masterData]
  );

  const recipientOptions = useMemo(() => {
    const s = new Set<string>(recipients.map((r) => r.name));
    for (const t of transactions) if (t.recipientName) s.add(t.recipientName);
    return Array.from(s).slice(0, 50);
  }, [recipients, transactions]);

  const vesselOptions = useMemo(() => {
    const s = new Set<string>(vessels.map((v) => v.name));
    for (const t of transactions) if (t.vesselName) s.add(t.vesselName);
    return Array.from(s).slice(0, 50);
  }, [vessels, transactions]);

  const ghatOptions = useMemo(() => {
    const s = new Set<string>(ghats.map((g) => g.name));
    for (const t of transactions) if (t.ghatName) s.add(t.ghatName);
    return Array.from(s).slice(0, 50);
  }, [ghats, transactions]);

  const deptOptions = useMemo(() => {
    const s = new Set<string>(departments.map((d) => d.name));
    for (const t of transactions) if (t.departmentName) s.add(t.departmentName);
    return Array.from(s).slice(0, 50);
  }, [departments, transactions]);

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);

  const now = getDhakaNow();
  const [txGroupId, setTxGroupId] = useState(() => makeSafeId('iss'));
  const [companyId, setCompanyId] = useState<CompanyId>(entryDefaultCompany);
  const [date, setDate] = useState(now.date);
  const [time, setTime] = useState(now.time);
  const [challanNo, setChallanNo] = useState(() => makeTxNumber('CHL'));
  const [locationId, setLocationId] = useState(stickyPrefs.lastLocationId || knownLocations[0]?.id || 'wh_main');
  const [recipientName, setRecipientName] = useState('');
  const [vesselName, setVesselName] = useState('');
  const [ghatName, setGhatName] = useState('');
  const [departmentName, setDepartmentName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [receiverAck, setReceiverAck] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<IssueLine[]>([
    {
      itemId: routeParam || '',
      enteredUnit: activeItems.find((i) => i.id === routeParam)?.baseUnitCode || 'PCS',
      qty: '',
    },
  ]);
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (activeCompany === 'smsi' || activeCompany === 'seaquant') {
      setCompanyId(activeCompany);
    }
  }, [activeCompany]);

  const [printChallan, setPrintChallan] = useState<{ challanNo: string; txs: InventoryTransaction[] } | null>(null);

  const balanceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of stockBalances) {
      map.set(b.id, b.usableScaled || 0);
    }
    return map;
  }, [stockBalances]);

  const issueHistory = useMemo(
    () =>
      transactions
        .filter(
          (t) =>
            t.type === TxType.ISSUE &&
            (activeCompany === 'all' || normalizeCompanyId(t.companyId) === activeCompany)
        )
        .slice(0, 60),
    [transactions, activeCompany]
  );

  const getAvailableScaled = (itemId: string) => {
    if (!itemId || !locationId) return 0;
    return balanceMap.get(buildBalanceId(itemId, locationId, companyId)) || 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canPost) return;

    const valid = lines.filter((l) => l.itemId && Number(l.qty) > 0);
    if (valid.length === 0) {
      showToast('error', tr(lang, 'অন্তত একটি আইটেম ও সঠিক পরিমাণ দিন।', 'Select at least one item with valid quantity.'));
      return;
    }

    const mapped = [];
    for (const l of valid) {
      const it = activeItems.find((x) => x.id === l.itemId);
      if (!it) continue;
      const qtyNum = Number(l.qty);
      if (!validateUnitDecimal(qtyNum, l.enteredUnit, units)) {
        showToast('error', tr(lang, `${it.name} এর জন্য পূর্ণসংখ্যা দিন।`, `${it.name} requires a whole number.`));
        return;
      }
      const factor = getConversionFactor(l.enteredUnit, it.baseUnitCode, it.alternateUnits);
      const reqScaled = scaleQty(qtyNum * factor);
      const avail = getAvailableScaled(it.id);
      if (avail < reqScaled) {
        showToast(
          'error',
          tr(
            lang,
            `${it.name}: পর্যাপ্ত স্টক নেই! মজুদ ${unscaleQty(avail)} ${it.baseUnitCode}`,
            `${it.name}: Insufficient stock! Available ${unscaleQty(avail)} ${it.baseUnitCode}`
          )
        );
        return;
      }
      mapped.push({ item: it, qty: qtyNum, enteredUnit: l.enteredUnit });
    }

    const loc = knownLocations.find((w) => w.id === locationId);
    const vessel = vessels.find((v) => v.name === vesselName);
    const ghat = ghats.find((g) => g.name === ghatName);

    setBusy(true);
    try {
      await postIssueBatch({
        user: profile,
        txGroupId,
        companyId,
        date,
        time,
        challanNo: challanNo.trim(),
        locationId,
        locationName: loc?.nameBn || loc?.name || 'Main Store',
        recipientName: recipientName.trim(),
        vesselId: vessel?.id,
        vesselName: vesselName.trim(),
        ghatId: ghat?.id,
        ghatName: ghatName.trim(),
        departmentName: departmentName.trim(),
        purpose: purpose.trim(),
        expectedReturnDate,
        receiverAck: receiverAck.trim(),
        notes: notes.trim(),
        lines: mapped,
      });

      updateStickyPrefs({ lastLocationId: locationId, lastCompanyId: companyId });
      showToast('success', tr(lang, `ইস্যু চালান ${challanNo} সফলভাবে সম্পন্ন হয়েছে!`, `Issue Challan ${challanNo} posted!`));
      setTxGroupId(makeSafeId('iss'));
      setChallanNo(makeTxNumber('CHL'));
      setLines([{ itemId: '', enteredUnit: 'PCS', qty: '' }]);
      setPurpose('');
      setNotes('');
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const openPrintForChallan = (chlNo: string) => {
    const matched = transactions.filter((t) => t.type === TxType.ISSUE && (t.challanNo === chlNo || t.txNumber === chlNo));
    if (matched.length > 0) setPrintChallan({ challanNo: chlNo, txs: matched });
  };

  return (
    <div className="space-y-6">
      {canPost && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="erp-card rounded-2xl p-5 lg:p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <ArrowUpRight className="h-5 w-5 text-[#0F766E] dark:text-teal-400" />
              <h2 className="text-base font-bold">
                {tr(lang, 'মালামাল ইস্যু / বিতরণ এন্ট্রি', 'Material Issue / Distribution')}
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500">{challanNo}</span>
          </div>

          <CompanyPicker
            value={companyId}
            onChange={setCompanyId}
            lang={lang}
            compact
            labelBn="কোন কোম্পানির মালামাল বিতরণ করছেন? *"
            labelEn="Issuing Company *"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'তারিখ *', 'Date *')}</label>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'সময়', 'Time')}</label>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'চালান নম্বর *', 'Challan No *')}</label>
              <input required value={challanNo} onChange={(e) => setChallanNo(e.target.value)} className="erp-input w-full rounded-lg px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'উৎস গুদাম (যেখান থেকে কাটবে) *', 'Source Store *')}</label>
              <select required value={locationId} onChange={(e) => setLocationId(e.target.value)} className="erp-input w-full rounded-lg px-3 py-2 text-sm">
                {knownLocations.map((w) => (
                  <option key={w.id} value={w.id}>{w.nameBn || w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'কাকে দিলেন (নিজে লিখুন) *', 'Recipient (type freely) *')}</label>
              <input list="smsi-recipients" required value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder={tr(lang, 'যার হাতে দিলেন তার নাম', 'Type recipient name')} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
              <datalist id="smsi-recipients">
                {recipientOptions.map((r) => <option key={r} value={r} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'মাদার ভেসেল (নিজে লিখুন)', 'Vessel (type freely)')}</label>
              <input list="smsi-vessels" value={vesselName} onChange={(e) => setVesselName(e.target.value)} placeholder={tr(lang, 'ভেসেলের নাম লিখুন', 'Type vessel name')} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
              <datalist id="smsi-vessels">
                {vesselOptions.map((v) => <option key={v} value={v} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'ঘাট / জায়গা (নিজে লিখুন)', 'Ghat / Place (type freely)')}</label>
              <input list="smsi-ghats" value={ghatName} onChange={(e) => setGhatName(e.target.value)} placeholder={tr(lang, 'জায়গা বা ঘাটের নাম লিখুন', 'Type ghat or place')} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
              <datalist id="smsi-ghats">
                {ghatOptions.map((g) => <option key={g} value={g} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr(lang, 'বিভাগ / অফিস (নিজে লিখুন)', 'Department / Office (type freely)')}</label>
              <input list="smsi-depts" value={departmentName} onChange={(e) => setDepartmentName(e.target.value)} placeholder={tr(lang, 'বিভাগ বা অফিসের নাম', 'Type department or office')} className="erp-input w-full rounded-lg px-3 py-2 text-sm" />
              <datalist id="smsi-depts">
                {deptOptions.map((d) => <option key={d} value={d} />)}
              </datalist>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">{tr(lang, 'ইস্যুকৃত আইটেমসমূহ', 'Issue Line Items')}</span>
              <button
                type="button"
                onClick={() => setLines([...lines, { itemId: '', enteredUnit: 'PCS', qty: '' }])}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {tr(lang, 'আরও আইটেম', 'Add Row')}
              </button>
            </div>

            {lines.map((line, idx) => {
              const it = activeItems.find((i) => i.id === line.itemId);
              const avail = it ? getAvailableScaled(it.id) : 0;
              const unitChoices = it ? [it.baseUnitCode, ...(it.alternateUnits?.map((a) => a.unitCode) || [])] : ['PCS'];
              return (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end rounded-lg border border-[var(--border-subtle)] bg-slate-50/60 dark:bg-slate-900/30 p-3">
                  <div className="col-span-12 sm:col-span-5">
                    <label className="block text-[11px] text-slate-500 mb-1">{tr(lang, 'আইটেম *', 'Item *')}</label>
                    <select
                      required
                      value={line.itemId}
                      onChange={(e) => {
                        const sel = activeItems.find((x) => x.id === e.target.value);
                        const next = [...lines];
                        next[idx] = { ...next[idx], itemId: e.target.value, enteredUnit: sel?.baseUnitCode || 'PCS' };
                        setLines(next);
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-sm"
                    >
                      <option value="">{tr(lang, 'আইটেম বেছে নিন', 'Select item')}</option>
                      {activeItems.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.nameBn ? `${x.nameBn} (${x.name})` : x.name} [{x.baseUnitCode}]
                        </option>
                      ))}
                    </select>
                    {it && (
                      <div className={`mt-1 text-xs font-mono ${avail > 0 ? 'text-[#064E3B] dark:text-emerald-400' : 'text-rose-600'}`}>
                        {tr(lang, 'বর্তমান মজুদ:', 'Available:')} {formatQty(avail, it.baseUnitCode, lang)}
                      </div>
                    )}
                  </div>
                  <div className="col-span-6 sm:col-span-3">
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
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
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
                      {unitChoices.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-1 text-right">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                        className="p-2 rounded text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={tr(lang, 'উদ্দেশ্য / কাজ', 'Purpose')} className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            <div>
              <input type="date" value={expectedReturnDate} onChange={(e) => setExpectedReturnDate(e.target.value)} title={tr(lang, 'সম্ভাব্য রিটার্ন তারিখ (ফেরতযোগ্য হলে)', 'Expected return date')} className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
            </div>
            <input value={receiverAck} onChange={(e) => setReceiverAck(e.target.value)} placeholder={tr(lang, 'গ্রহীতার স্বাক্ষর / নোট', 'Receiver acknowledgement')} className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm" />
          </div>

          <div className="flex justify-end border-t border-[var(--border-subtle)] pt-4">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#064E3B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer disabled:opacity-60"
            >
              {busy ? tr(lang, 'যাচাই ও ইস্যু হচ্ছে...', 'Validating & Issuing...') : tr(lang, 'মালামাল ইস্যু করুন', 'Post Issue Challan')}
            </button>
          </div>
        </form>
      )}

      {/* Issue History with Printable A4 Challan */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h3 className="text-sm font-bold">{tr(lang, 'ইস্যু ইতিহাস ও চালান প্রিন্ট', 'Issue History & Challans')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'তারিখ', 'Date')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'কোম্পানি', 'Company')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'চালান নং', 'Challan')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'আইটেম', 'Item')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'গ্রহীতা / ভেসেল', 'Recipient / Vessel')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'পরিমাণ', 'Qty')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'প্রিন্ট', 'Print')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {issueHistory.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'কোনো ইস্যু রেকর্ড নেই।', 'No issue records yet.')}</td></tr>
              ) : (
                issueHistory.map((t) => {
                  const co = getCompanyMeta(t.companyId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 text-xs tabular-nums">{t.date}</td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${co.textClass}`}>
                        {lang === 'bn' ? co.shortNameBn : co.shortName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{t.challanNo || t.txNumber}</td>
                      <td className="px-4 py-3 font-medium">{t.itemName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        {t.recipientName || '—'} {t.vesselName ? `· ${t.vesselName}` : ''} {t.ghatName ? `· ${t.ghatName}` : ''}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        {formatQty(t.qtyScaled, t.unit, lang)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openPrintForChallan(t.challanNo || t.txNumber)}
                          className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-[#064E3B] dark:text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          {tr(lang, 'চালান', 'Challan')}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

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
