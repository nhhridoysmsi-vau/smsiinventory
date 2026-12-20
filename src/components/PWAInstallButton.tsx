import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWA';
import { useERP } from '../context/ERPContext';
import { tr } from '../i18n/translations';

interface Props {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<Props> = ({ compact = false, className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { lang } = useERP();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#D4AF37] text-[#0B1729] font-semibold transition-colors hover:bg-[#c59f2a] whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        } ${className}`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{tr(lang, 'অ্যাপ ইনস্টল', 'Install App')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#D4AF37]/60 text-[#D4AF37] font-medium transition-colors hover:bg-[#D4AF37]/10 whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          } ${className}`}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>{tr(lang, 'iPhone-এ ইনস্টল', 'Install on iOS')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0E1B2E] border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tr(lang, 'iPhone / iPad-এ ইনস্টল করুন', 'Install on iPhone / iPad')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>{tr(lang, 'Safari ব্রাউজারের নিচে Share বাটনে ট্যাপ করুন।', 'Tap the Share button in Safari toolbar.')}</li>
                <li>{tr(lang, 'নিচে স্ক্রল করে "Add to Home Screen" নির্বাচন করুন।', 'Scroll down and tap "Add to Home Screen".')}</li>
                <li>{tr(lang, 'উপরে "Add" বাটনে ট্যাপ করলেই অ্যাপটি হোম স্ক্রিনে যুক্ত হবে।', 'Tap "Add" to place SMSI INVENTORY PRO on your home screen.')}</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#064E3B] py-2.5 text-sm font-medium text-white hover:bg-[#043B2D] cursor-pointer"
              >
                {tr(lang, 'বন্ধ করুন', 'Close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
