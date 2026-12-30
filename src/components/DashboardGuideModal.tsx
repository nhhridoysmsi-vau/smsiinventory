import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  MapPin,
  RotateCcw,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { tr } from '../i18n/translations';
import { COMPANIES, NavRoute } from '../types/erp';
import { useERP } from '../context/ERPContext';

interface Props {
  onClose: () => void;
  onNavigate: (route: NavRoute) => void;
}

export const DashboardGuideModal: React.FC<Props> = ({ onClose, onNavigate }) => {
  const { lang } = useERP();

  const steps: Array<{
    step: string;
    title: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
    route: NavRoute;
    cta: string;
    color: string;
  }> = [
    {
      step: '১',
      title: tr(lang, 'মাল কিনুন (স্টক-ইন)', 'Buy Stock (In)'),
      desc: tr(
        lang,
        'স্যান মেরিন নাকি সিকোয়ান্ট—কোম্পানি বেছে নিয়ে আইটেম, পরিমাণ, দর ও কোন গুদামে রাখবেন তা এন্ট্রি দিন।',
        'Pick San Marine or Seaquant, then enter item, quantity, price, and storage place.'
      ),
      icon: ShoppingCart,
      route: 'quick_entry',
      cta: tr(lang, 'কিনুন এন্ট্রি', 'Buy Entry'),
      color: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      step: '২',
      title: tr(lang, 'কোথায় স্টক আছে দেখুন', 'See Stock Locations'),
      desc: tr(
        lang,
        'গুদাম, অফিস বা যেকোনো জায়গায় কোন কোম্পানির কত মাল আছে তা ড্যাশবোর্ডের শিরোনামে ক্লিক করেই দেখুন।',
        'Click dashboard headlines to see exact stock per company across every warehouse or place.'
      ),
      icon: MapPin,
      route: 'inventory',
      cta: tr(lang, 'স্টক লেজার', 'Stock Ledger'),
      color: 'text-teal-700 dark:text-teal-400',
    },
    {
      step: '৩',
      title: tr(lang, 'বিতরণ করুন (ইস্যু চালান)', 'Issue with Challan'),
      desc: tr(
        lang,
        'যাকে বা যে ভেসেলে মাল দেবেন, তার নাম ও ফেরতযোগ্য কিনা নির্বাচন করুন। কোম্পানির নামে A4 চালান প্রিন্ট হবে।',
        'Select recipient/vessel and returnable flag. Official A4 challan prints with company branding.'
      ),
      icon: ArrowUpRight,
      route: 'issue',
      cta: tr(lang, 'ইস্যু করুন', 'Issue Stock'),
      color: 'text-sky-700 dark:text-sky-400',
    },
    {
      step: '৪',
      title: tr(lang, 'ফেরত নিন (রিটার্ন)', 'Track Returns'),
      desc: tr(
        lang,
        'ফেরতযোগ্য মালের বাকি হিসাব স্বয়ংক্রিয়ভাবে দেখাবে। এক ক্লিকে ফেরত এন্ট্রি দিলে মূল কোম্পানির স্টকে যুক্ত হবে।',
        'Pending returnables update automatically. One-click return adds items back to the owning company.'
      ),
      icon: RotateCcw,
      route: 'return',
      cta: tr(lang, 'রিটার্ন নিন', 'Return Items'),
      color: 'text-amber-700 dark:text-amber-400',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="erp-modal w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl animate-erp-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-[var(--surface-bg)] px-6 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {tr(lang, 'সহজ ব্যবহার নির্দেশিকা (৪ ধাপে)', 'Simple 4-Step Guide')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                lang,
                'উভয় কোম্পানির হিসাব আলাদা রেখে সহজে মালামাল পরিচালনা করুন',
                'Manage both companies cleanly with zero confusion'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Two companies explanation */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)]/50 p-4 space-y-2.5">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#D4AF37]" />
              {tr(lang, 'দুই কোম্পানির আলাদা হিসাব কিভাবে কাজ করে?', 'How Separate Company Accounting Works')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-[var(--surface-bg)] border border-[var(--border-subtle)] p-3">
                <div className={`font-bold ${COMPANIES.smsi.textClass}`}>{COMPANIES.smsi.name}</div>
                <p className="text-slate-500 dark:text-slate-400 mt-1">
                  {tr(
                    lang,
                    'স্যান মেরিনের সব কেনা, স্টক, চালান ও পুরোনো সকল রেকর্ড আলাদাভাবে এই নামে থাকবে।',
                    'All San Marine purchases, balances, challans, and legacy records stay isolated here.'
                  )}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--surface-bg)] border border-[var(--border-subtle)] p-3">
                <div className={`font-bold ${COMPANIES.seaquant.textClass}`}>{COMPANIES.seaquant.name}</div>
                <p className="text-slate-500 dark:text-slate-400 mt-1">
                  {tr(
                    lang,
                    'সিকোয়ান্টের কেনা, স্টক ও বিতরণ সম্পূর্ণ আলাদা — স্যান মেরিনের সাথে কখনোই মিশবে না।',
                    'Seaquant purchases, stock, and issues are fully separate and never mix with San Marine.'
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* 4 Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {steps.map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.step}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold inline-flex items-center gap-1.5 ${s.color}`}>
                        <Icon className="h-4 w-4" />
                        {tr(lang, `ধাপ ${s.step}`, `Step ${s.step}`)}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{s.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{s.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate(s.route);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] dark:text-[#D4AF37] hover:underline cursor-pointer w-fit"
                  >
                    {s.cta}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Extra clarity tip */}
          <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 pt-1">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p>
              {tr(
                lang,
                'উপরের বার থেকে "সব" / "স্যান মেরিন" / "সিকোয়ান্ট" সিলেক্ট করলেই পুরো অ্যাপের ড্যাশবোর্ড, রিপোর্ট ও স্টক তালিকা সাথে সাথে ফিল্টার হয়ে যাবে।',
                'Switch between All, San Marine, and Seaquant in the top bar anytime to filter the entire app immediately.'
              )}
            </p>
          </div>
          <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Users className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <p>
              {tr(
                lang,
                'ড্যাশবোর্ডের প্রতিটি বড় শিরোনামে (কেনা, দেওয়া, ফেরত, স্টক, গুদাম, গ্রহীতা) ক্লিক করলেই ভেতরে সব বিস্তারিত তালিকা ও সার্চ অপশন খুলবে।',
                'Click any headline card on the dashboard (Purchases, Issues, Returns, Stock, Locations, Recipients) for full searchable details.'
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
