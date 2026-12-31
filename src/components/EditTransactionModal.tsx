import React, { useState } from 'react';
import { Building2, Pencil, Trash2, X } from 'lucide-react';
import { CompanyId, InventoryTransaction, TxStatus, TxType, UserProfile } from '../types/erp';
import { tr, TX_TYPE_LABELS } from '../i18n/translations';
import { useERP } from '../context/ERPContext';
import { formatQty, getCompanyMeta, normalizeCompanyId } from '../utils/units';
import {
  editTransactionDetails,
  reassignTransactionCompany,
} from '../services/inventoryEngine';
import { getFriendlyBnError } from '../lib/firebase';
import { CompanyPicker } from './CompanyPicker';

interface Props {
  txRecord: InventoryTransaction;
  user: UserProfile;
  onClose: () => void;
  onRequestDelete?: () => void;
}

export const EditTransactionModal: React.FC<Props> = ({ txRecord, user, onClose, onRequestDelete }) => {
  const { lang, showToast } = useERP();
  const currentCoId = normalizeCompanyId(txRecord.companyId);
  const currentCo = getCompanyMeta(currentCoId);

  const canMoveCompany =
    txRecord.status !== TxStatus.REVERSED &&
    txRecord.type !== TxType.TRANSFER &&
    txRecord.type !== TxType.ADJUSTMENT &&
    txRecord.type !== TxType.REVERSAL;

  const [tab, setTab] = useState<'edit' | 'company'>('company');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Company reassignment fields
  const [newCompanyId, setNewCompanyId] = useState<CompanyId>(
    currentCoId === 'smsi' ? 'seaquant' : 'smsi'
  );
  const [moveReason, setMoveReason] = useState('');

  // Metadata edit fields
  const [date, setDate] = useState(txRecord.date || '');
  const [invoiceNo, setInvoiceNo] = useState(txRecord.invoiceNo || '');
  const [challanNo, setChallanNo] = useState(txRecord.challanNo || '');
  const [supplierName, setSupplierName] = useState(txRecord.supplierName || '');
  const [recipientName, setRecipientName] = useState(txRecord.recipientName || '');
  const [vesselName, setVesselName] = useState(txRecord.vesselName || '');
  const [ghatName, setGhatName] = useState(txRecord.ghatName || '');
  const [expectedReturnDate, setExpectedReturnDate] = useState(txRecord.expectedReturnDate || '');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial' | 'due'>(
    txRecord.paymentStatus || 'paid'
  );
  const [notes, setNotes] = useState(txRecord.notes || '');

  const handleMoveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await reassignTransactionCompany({
        user,
        txRecord,
        newCompanyId,
        reason: moveReason.trim(),
      });
      showToast(
        'success',
        tr(
          lang,
          `কোম্পানি সফলভাবে ${getCompanyMeta(newCompanyId).shortNameBn}-এ পরিবর্তন হয়েছে ও স্টক ব্যালেন্স আপডেট হয়েছে।`,
          `Moved to ${getCompanyMeta(newCompanyId).shortName} and rebalanced stock.`
        )
      );
      onClose();
    } catch (err) {
      const msg = getFriendlyBnError(err, lang);
      setFormError(msg);
      showToast('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await editTransactionDetails({
        user,
        txRecord,
        date,
        invoiceNo,
        challanNo,
        supplierName,
        recipientName,
        vesselName,
        ghatName,
        expectedReturnDate,
        paymentStatus: txRecord.type === TxType.PURCHASE ? paymentStatus : undefined,
        notes,
      });
      showToast(
        'success',
        tr(lang, 'লেনদেনের তথ্য সফলভাবে আপডেট হয়েছে।', 'Transaction details updated.')
      );
      onClose();
    } catch (err) {
      const msg = getFriendlyBnError(err, lang);
      setFormError(msg);
      showToast('error', msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="erp-modal w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl animate-erp-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[var(--surface-bg)] px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-slate-500">
              {txRecord.txNumber} · {TX_TYPE_LABELS[txRecord.type][lang]} ·{' '}
              <span className={`font-sans font-semibold ${currentCo.textClass}`}>
                {lang === 'bn' ? currentCo.shortNameBn : currentCo.shortName}
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5 truncate">
              {txRecord.itemName} ({formatQty(txRecord.qtyScaled, txRecord.unit, lang)})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--surface-muted)] rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('company');
                setFormError(null);
              }}
              className={`py-2 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'company'
                  ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              {tr(lang, 'কোম্পানি পরিবর্তন', 'Change Company')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('edit');
                setFormError(null);
              }}
              className={`py-2 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'edit'
                  ? 'bg-[var(--surface-bg)] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              {tr(lang, 'তথ্য এডিট করুন', 'Edit Details')}
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-6">
          {formError && (
            <div className="mb-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 break-words select-text leading-relaxed">
              {formError}
            </div>
          )}
          {tab === 'company' ? (
            canMoveCompany ? (
              <form onSubmit={(e) => void handleMoveCompany(e)} className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {tr(
                    lang,
                    'এই এন্ট্রিটি অন্য কোম্পানিতে সরালে উভয় কোম্পানির স্টক ব্যালেন্স স্বয়ংক্রিয়ভাবে হিসাব মিলিয়ে নেওয়া হবে। (পুরোনো এন্ট্রিগুলো প্রাথমিকভাবে San Marine-এ থাকে।)',
                    'Moving this entry automatically rebalances stock between both companies. Legacy entries default to San Marine.'
                  )}
                </p>

                <CompanyPicker
                  value={newCompanyId}
                  onChange={setNewCompanyId}
                  lang={lang}
                  compact
                  labelBn="নতুন কোম্পানি নির্বাচন করুন *"
                  labelEn="Select New Company *"
                />

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {tr(lang, 'পরিবর্তনের কারণ (ঐচ্ছিক)', 'Reason (optional)')}
                  </label>
                  <input
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                    placeholder={tr(lang, 'যেমন: ভুল কোম্পানিতে এন্ট্রি হয়েছিল', 'e.g., Entered under wrong company')}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                  />
                </div>

                {newCompanyId === currentCoId && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {tr(
                      lang,
                      'এই এন্ট্রিটি আগেই এই কোম্পানিতে আছে। অন্য কোম্পানিটি নির্বাচন করুন।',
                      'Already assigned to this company. Pick the other company.'
                    )}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] text-xs cursor-pointer"
                  >
                    {tr(lang, 'বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={busy || newCompanyId === currentCoId}
                    className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043B2D] cursor-pointer disabled:opacity-50"
                  >
                    {busy
                      ? tr(lang, 'পরিবর্তন হচ্ছে...', 'Moving...')
                      : tr(lang, 'কোম্পানি পরিবর্তন করুন', 'Move to Company')}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-slate-500 py-4 leading-relaxed">
                {tr(
                  lang,
                  'রিভার্স হওয়া লেনদেন, ট্রান্সফার বা অ্যাডজাস্টমেন্ট সরাসরি অন্য কোম্পানিতে সরানো যাবে না। প্রয়োজনে নতুন সঠিক এন্ট্রি করুন।',
                  'Reversed transactions, transfers, or adjustments cannot be moved directly. Please post a corrected entry instead.'
                )}
              </p>
            )
          ) : (
            <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {tr(lang, 'তারিখ', 'Date')}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                  />
                </div>
                {txRecord.type === TxType.PURCHASE ? (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {tr(lang, 'পেমেন্ট অবস্থা', 'Payment Status')}
                    </label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'partial' | 'due')}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs"
                    >
                      <option value="paid">{tr(lang, 'পরিশোধ (Paid)', 'Paid')}</option>
                      <option value="partial">{tr(lang, 'আংশিক (Partial)', 'Partial')}</option>
                      <option value="due">{tr(lang, 'বাকি (Due)', 'Due')}</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {tr(lang, 'ফেরতের শেষ তারিখ', 'Expected Return')}
                    </label>
                    <input
                      type="date"
                      value={expectedReturnDate}
                      onChange={(e) => setExpectedReturnDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {txRecord.type === TxType.PURCHASE
                      ? tr(lang, 'ইনভয়েস নম্বর', 'Invoice No')
                      : tr(lang, 'চালান নম্বর', 'Challan No')}
                  </label>
                  <input
                    value={txRecord.type === TxType.PURCHASE ? invoiceNo : challanNo}
                    onChange={(e) =>
                      txRecord.type === TxType.PURCHASE
                        ? setInvoiceNo(e.target.value)
                        : setChallanNo(e.target.value)
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    {txRecord.type === TxType.PURCHASE
                      ? tr(lang, 'সাপ্লায়ারের নাম', 'Supplier Name')
                      : tr(lang, 'গ্রহীতার নাম', 'Recipient Name')}
                  </label>
                  <input
                    value={txRecord.type === TxType.PURCHASE ? supplierName : recipientName}
                    onChange={(e) =>
                      txRecord.type === TxType.PURCHASE
                        ? setSupplierName(e.target.value)
                        : setRecipientName(e.target.value)
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {txRecord.type !== TxType.PURCHASE && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {tr(lang, 'ভেসেল', 'Vessel')}
                    </label>
                    <input
                      value={vesselName}
                      onChange={(e) => setVesselName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      {tr(lang, 'ঘাট / লোকেশন', 'Ghat / Location')}
                    </label>
                    <input
                      value={ghatName}
                      onChange={(e) => setGhatName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  {tr(lang, 'মন্তব্য / নোটস', 'Remarks / Notes')}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
                />
              </div>

              <div className="rounded-lg bg-[var(--surface-muted)]/60 p-3 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {tr(
                  lang,
                  'পরিমাণ বা আইটেম ভুল হলে পাশের "রিভার্স" বাটন দিয়ে এন্ট্রিটি বাতিল করে নতুন সঠিক এন্ট্রি দিন—এতে স্টক হিসাব ও অডিট লগ কখনো নষ্ট হয় না।',
                  'If the quantity or item itself is wrong, use the Reverse button to safely undo its stock impact, then post the corrected entry.'
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {onRequestDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestDelete();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {tr(lang, 'স্থায়ীভাবে ডিলিট করুন', 'Delete Entry')}
                  </button>
                ) : <span />}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] text-xs cursor-pointer"
                  >
                    {tr(lang, 'বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#043B2D] cursor-pointer disabled:opacity-50"
                  >
                    {busy
                      ? tr(lang, 'সেভ হচ্ছে...', 'Saving...')
                      : tr(lang, 'সংশোধন সেভ করুন', 'Save Changes')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
