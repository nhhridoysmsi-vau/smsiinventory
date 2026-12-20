import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Printer, Search, StopCircle, ArrowUpRight } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { tr } from '../i18n/translations';
import { formatQty } from '../utils/units';

export const QRCodeView: React.FC = () => {
  const { lang, items, stockBalances, navigateWithParam, showToast } = useERP();
  const [selectedCode, setSelectedCode] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const scannerRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    let active = true;
    const generate = async () => {
      const next: Record<string, string> = {};
      for (const it of items.slice(0, 40)) {
        const val = it.barcode || it.sku;
        try {
          next[it.id] = await QRCode.toDataURL(val, { width: 180, margin: 1 });
        } catch {
          // ignore
        }
      }
      if (active) setQrMap(next);
    };
    void generate();
    return () => {
      active = false;
    };
  }, [items]);

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, []);

  const startCameraScan = async () => {
    setScanning(true);
    setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('smsi-qr-reader');
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            setSelectedCode(decoded);
            setManualCode(decoded);
            void stopScanner();
            showToast('success', `${tr(lang, 'স্ক্যান সফল:', 'Scanned:')} ${decoded}`);
          },
          () => {}
        );
      } catch {
        setScanning(false);
        showToast(
          'warning',
          tr(lang, 'ক্যামেরা চালু করা যায়নি। নিচে ম্যানুয়ালি কোড লিখুন।', 'Camera unavailable. Use manual code entry.')
        );
      }
    }, 100);
  };

  const matchedItem = items.find(
    (i) =>
      i.barcode?.toLowerCase() === selectedCode.trim().toLowerCase() ||
      i.sku.toLowerCase() === selectedCode.trim().toLowerCase()
  );

  const matchedStock = matchedItem
    ? stockBalances
        .filter((b) => b.itemId === matchedItem.id)
        .reduce((acc, b) => acc + (b.usableScaled || 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      {/* Scanner & Lookup */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{tr(lang, 'QR কোড / বারকোড স্ক্যানার', 'QR / Barcode Scanner')}</h2>
            {!scanning ? (
              <button
                type="button"
                onClick={() => void startCameraScan()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#064E3B] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                {tr(lang, 'ক্যামেরা চালু করুন', 'Start Camera')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopScanner()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <StopCircle className="h-4 w-4" />
                {tr(lang, 'বন্ধ করুন', 'Stop')}
              </button>
            )}
          </div>

          {scanning && (
            <div id="smsi-qr-reader" className="w-full max-w-sm mx-auto overflow-hidden rounded-lg border border-slate-300" />
          )}

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedCode(manualCode)}
                placeholder={tr(lang, 'ম্যানুয়ালি SKU বা বারকোড লিখুন...', 'Enter SKU or barcode manually...')}
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-transparent text-sm font-mono"
              />
            </div>
            <button
              type="button"
              onClick={() => setSelectedCode(manualCode)}
              className="px-4 py-2 rounded-lg bg-[#0B1729] text-white text-xs font-semibold cursor-pointer"
            >
              {tr(lang, 'খুঁজুন', 'Lookup')}
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 flex flex-col justify-center">
          {!selectedCode ? (
            <p className="text-sm text-slate-500 text-center">
              {tr(lang, 'স্ক্যান বা কোড লিখলে এখানে আইটেমের বর্তমান স্টক ও দ্রুত অ্যাকশন দেখা যাবে।', 'Scan or enter a code to view live stock and quick actions.')}
            </p>
          ) : matchedItem ? (
            <div className="space-y-3">
              <div>
                <div className="text-xs font-mono text-slate-500">{matchedItem.sku}</div>
                <div className="text-lg font-bold">{matchedItem.nameBn || matchedItem.name}</div>
                <div className="text-sm font-mono font-semibold text-[#064E3B] dark:text-[#D4AF37]">
                  {tr(lang, 'মোট ব্যবহারযোগ্য স্টক:', 'Total Usable Stock:')} {formatQty(matchedStock, matchedItem.baseUnitCode, lang)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => navigateWithParam('issue', matchedItem.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#064E3B] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <ArrowUpRight className="h-4 w-4" />
                  {tr(lang, 'দ্রুত ইস্যু', 'Quick Issue')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateWithParam('inventory', matchedItem.id)}
                  className="rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  {tr(lang, 'লেজার দেখুন', 'View Ledger')}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-rose-600 text-center">
              {tr(lang, `"${selectedCode}" কোডের কোনো আইটেম পাওয়া যায়নি।`, `No item found for code "${selectedCode}".`)}
            </p>
          )}
        </div>
      </div>

      {/* Printable Label Grid */}
      <div className="print-container rounded-xl border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] p-5 space-y-4">
        <div className="no-print flex items-center justify-between">
          <h3 className="text-sm font-bold">{tr(lang, 'আইটেম QR লেবেল (প্রিন্টযোগ্য)', 'Printable Item QR Labels')}</h3>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1729] text-[#D4AF37] px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            {tr(lang, 'লেবেল প্রিন্ট', 'Print Labels')}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {items.slice(0, 40).map((it) => (
            <div key={it.id} className="border border-slate-300 rounded-lg p-3 text-center bg-white text-slate-900">
              {qrMap[it.id] ? (
                <img src={qrMap[it.id]} alt={it.sku} className="mx-auto h-28 w-28" />
              ) : (
                <div className="h-28 w-28 mx-auto bg-slate-100 rounded" />
              )}
              <div className="text-xs font-bold truncate mt-1">{it.name}</div>
              <div className="text-[11px] font-mono text-slate-600">{it.sku} · {it.baseUnitCode}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
