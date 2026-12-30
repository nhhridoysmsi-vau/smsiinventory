import React from 'react';
import { BookOpen, Globe, Palette, Smartphone, Trash2, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { APP_VERSION, SUPER_ADMIN_EMAIL, ThemeMode } from '../types/erp';
import { COMPANY_INFO, ROLE_LABELS, tr } from '../i18n/translations';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { deleteOfflineDraft } from '../services/offlineStore';

export const SettingsView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, setLang, theme, setTheme, offlineDrafts, refreshOfflineDrafts, showToast } = useERP();

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Account & App Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Shield className="h-4 w-4 text-[#064E3B] dark:text-[#D4AF37]" />
            {tr(lang, 'আমার অ্যাকাউন্ট', 'My Account')}
          </div>
          <div className="text-sm space-y-1">
            <div className="font-semibold">{profile?.fullName}</div>
            <div className="text-xs font-mono text-slate-500">{profile?.email}</div>
            <div className="text-xs text-[#064E3B] dark:text-[#D4AF37] font-semibold">
              {profile?.role ? ROLE_LABELS[profile.role][lang] : ''} · {COMPANY_INFO.timezone} · {COMPANY_INFO.currency}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Smartphone className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
            {tr(lang, 'অ্যাপ ও সংস্করণ (PWA)', 'App & Version (PWA)')}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <div><strong>{COMPANY_INFO.appName}</strong> · v{APP_VERSION}</div>
            <div>{tr(lang, 'দুই কোম্পানি: San Marine Survey & Inspection ও Seaquant Marine Services।', 'Two Companies: San Marine Survey & Inspection & Seaquant Marine Services.')}</div>
            <div>{tr(lang, 'নতুন আপডেট এলে উপরের সবুজ ব্যানারে "আপডেট করুন" দেখাবে (কোনো ডেটা হারাবে না)।', 'When a new release deploys, a green "Update Now" banner appears at the top (zero data loss).')}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {tr(lang, 'আপডেট চেক করুন', 'Check Update')}
            </button>
          </div>
        </div>
      </div>

      {/* Language & Theme */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Globe className="h-4 w-4" />
            {tr(lang, 'ভাষা নির্বাচন', 'Language')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`rounded-lg py-2.5 text-sm font-semibold border cursor-pointer ${
                lang === 'bn' ? 'bg-[#064E3B] text-white border-[#064E3B]' : 'border-[var(--border-subtle)]'
              }`}
            >
              বাংলা (ডিফল্ট)
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded-lg py-2.5 text-sm font-semibold border cursor-pointer ${
                lang === 'en' ? 'bg-[#064E3B] text-white border-[#064E3B]' : 'border-[var(--border-subtle)]'
              }`}
            >
              English
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Palette className="h-4 w-4" />
            {tr(lang, 'ডিজাইন থিম', 'Appearance Theme')}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
            {([
              { id: 'light', label: tr(lang, 'লাইট', 'Light') },
              { id: 'dark', label: tr(lang, 'ডার্ক', 'Dark') },
              { id: 'maritime', label: tr(lang, 'মেরিটাইম', 'Maritime') },
            ] as Array<{ id: ThemeMode; label: string }>).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`rounded-lg py-2.5 border cursor-pointer ${
                  theme === t.id ? 'bg-[#0B1729] text-[#D4AF37] border-[#0B1729]' : 'border-[var(--border-subtle)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Offline Drafts Queue */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-5 space-y-3">
        <h3 className="text-sm font-bold">
          {tr(lang, `অফলাইন ড্রাফট ও সিঙ্ক তালিকা (${offlineDrafts.length})`, `Offline Drafts Queue (${offlineDrafts.length})`)}
        </h3>
        <p className="text-xs text-slate-500">
          {tr(
            lang,
            'অফলাইন ড্রাফটগুলো আপনার ডিভাইসের নিরাপদ IndexedDB-তে থাকে। ইন্টারনেট ফিরে এলে সংশ্লিষ্ট ফর্ম থেকে পোস্ট না করা পর্যন্ত এটি নিশ্চিত স্টক হিসেবে গণ্য হয় না।',
            'Offline drafts stay in user-scoped IndexedDB and are never counted as confirmed stock until posted online.'
          )}
        </p>
        {offlineDrafts.length > 0 && (
          <div className="divide-y divide-[var(--border-subtle)]">
            {offlineDrafts.map((d) => (
              <div key={d.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold">{d.summary}</div>
                  <div className="text-slate-500 font-mono">Status: {d.status} · ID: {d.id}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    await deleteOfflineDraft(profile.uid, d.id);
                    await refreshOfflineDrafts();
                    showToast('info', tr(lang, 'ড্রাফট মুছে ফেলা হয়েছে।', 'Draft removed.'));
                  }}
                  className="p-1.5 text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Plain-Bengali Deployment & Admin Guide */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-bold text-[#064E3B] dark:text-[#D4AF37]">
          <BookOpen className="h-5 w-5" />
          {tr(lang, 'ব্যবহার ও সেটআপ গাইড (সহজ বাংলায়)', 'Setup & Deployment Guide')}
        </div>
        <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            <strong>Super Admin অ্যাকাউন্ট:</strong> প্রথম Super Admin ইমেইল হিসেবে{' '}
            <code className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{SUPER_ADMIN_EMAIL}</code>{' '}
            নিরাপদভাবে Firestore Security Rules-এ সেট করা হয়েছে। Google দিয়ে এই ইমেইলে লগইন করলেই পূর্ণ নিয়ন্ত্রণ পাবেন।
          </li>
          <li>
            <strong>ইমেইল/পাসওয়ার্ড লগইন চালু করা:</strong> Google লগইন এখনই চালু আছে। আপনি যদি কর্মীদের জন্য সাধারণ Email/Password লগইন চালু করতে চান, তাহলে <em>Firebase Console → Authentication → Sign-in method → Email/Password → Enable</em> করুন।
          </li>
          <li>
            <strong>নতুন কর্মী অনুমোদন:</strong> যেকোনো নতুন কর্মী নিবন্ধন করলে স্বয়ংক্রিয়ভাবে <em>Pending</em> অবস্থায় থাকবেন। আপনি <strong>ব্যবহারকারী ব্যবস্থাপনা</strong> পেজ থেকে অনুমোদন ও রোল নির্ধারণ করবেন।
          </li>
          <li>
            <strong>মোবাইল ও কম্পিউটারে ইনস্টল:</strong> Chrome বা Edge ব্রাউজারে <strong>অ্যাপ ইনস্টল</strong> বাটনে ক্লিক করলেই ডেস্কটপ ও মোবাইলের হোম স্ক্রিনে অ্যাপ হিসেবে ইনস্টল হবে।
          </li>
          <li>
            <strong>নিরাপদ ব্যাকআপ রুটিন:</strong> প্রতি সপ্তাহে অন্তত একবার <strong>ব্যাকআপ ও ইমপোর্ট → JSON ব্যাকআপ ডাউনলোড</strong> করে আপনার Google Drive বা নিরাপদ ড্রাইভে সংরক্ষণ করুন।
          </li>
        </ol>
      </div>
    </div>
  );
};
