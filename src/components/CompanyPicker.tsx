import React from 'react';
import { Building2, Check } from 'lucide-react';
import { AppLanguage, COMPANY_LIST, CompanyId } from '../types/erp';
import { tr } from '../i18n/translations';

interface Props {
  value: CompanyId;
  onChange: (companyId: CompanyId) => void;
  lang: AppLanguage;
  labelBn?: string;
  labelEn?: string;
  compact?: boolean;
}

export const CompanyPicker: React.FC<Props> = ({
  value,
  onChange,
  lang,
  labelBn = 'কোন কোম্পানির হিসাব? *',
  labelEn = 'Select Company *',
  compact = false,
}) => {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
        <Building2 className="h-3.5 w-3.5 text-slate-500" />
        <span>{tr(lang, labelBn, labelEn)}</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {COMPANY_LIST.map((co) => {
          const active = value === co.id;
          return (
            <button
              key={co.id}
              type="button"
              onClick={() => onChange(co.id)}
              aria-pressed={active}
              className={`flex items-center justify-between gap-3 rounded-xl border text-left transition-all cursor-pointer ${
                compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
              } ${
                active
                  ? co.id === 'smsi'
                    ? 'border-[#064E3B] bg-[#064E3B] text-white shadow-sm'
                    : 'border-[#0C4A6E] bg-[#0C4A6E] text-white shadow-sm'
                  : 'border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      active
                        ? co.id === 'smsi'
                          ? 'bg-[#D4AF37]'
                          : 'bg-[#38BDF8]'
                        : co.dotColorClass
                    }`}
                  />
                  <span className={`font-bold truncate ${compact ? 'text-xs' : 'text-sm'}`}>
                    {lang === 'bn' ? co.shortNameBn : co.shortName}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-semibold ${
                      active ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {co.code}
                  </span>
                </div>
                <div
                  className={`text-[11px] truncate mt-0.5 pl-4 ${
                    active ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {co.name}
                </div>
              </div>
              {active && <Check className="h-4 w-4 shrink-0 text-[#D4AF37]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
