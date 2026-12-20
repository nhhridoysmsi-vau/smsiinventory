import React, { useState } from 'react';
import {
  ShieldCheck,
  MailCheck,
  Clock,
  Ban,
  LogOut,
  RefreshCw,
  Anchor,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { COMPANY_INFO, ROLE_LABELS, tr } from '../i18n/translations';
import { UserRole, UserStatus } from '../types/erp';
import { getFriendlyBnError } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

const HARBOR_BG = '/src/assets/images/smsi_login_harbor_1797755416104.jpg';
const APP_ICON = '/src/assets/images/smsi_app_icon_1797755414502.jpg';

export const AuthScreen: React.FC = () => {
  const {
    firebaseUser,
    profile,
    profileLoading,
    emailNotVerified,
    signInWithGoogle,
    signInEmail,
    registerEmail,
    resendVerification,
    refreshProfile,
    signOut,
  } = useAuth();
  const { lang, setLang } = useERP();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Login form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
  const [fullName, setFullName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [mobile, setMobile] = useState('');
  const [designation, setDesignation] = useState('');
  const [requestedRole, setRequestedRole] = useState<UserRole>(UserRole.STAFF);

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInEmail(email, password);
      } else {
        if (!fullName.trim() || !mobile.trim() || !designation.trim()) {
          throw new Error(
            tr(lang, 'অনুগ্রহ করে নাম, মোবাইল নম্বর এবং পদবি পূরণ করুন।', 'Please fill full name, mobile number, and designation.')
          );
        }
        await registerEmail({
          fullName,
          employeeId,
          email,
          password,
          mobile,
          designation,
          requestedRole,
        });
        setInfo(
          tr(
            lang,
            'আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে। লিংকে ক্লিক করে যাচাই করার পর অ্যাডমিন অনুমোদন করবেন।',
            'A verification link has been sent to your email. Please verify before admin approval.'
          )
        );
      }
    } catch (err) {
      setError(getFriendlyBnError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  // Gate 1: Email verification required
  if (firebaseUser && emailNotVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1729] p-4">
        <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#11223C] p-8 text-center text-white shadow-xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#D4AF37]/15 text-[#D4AF37]">
            <MailCheck className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold">{tr(lang, 'ইমেইল যাচাইকরণ প্রয়োজন', 'Email Verification Required')}</h2>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed">
            {tr(
              lang,
              `নিরাপত্তার জন্য ${firebaseUser.email} ঠিকানায় পাঠানো ভেরিফিকেশন লিংকে ক্লিক করুন।`,
              `For security, please click the verification link sent to ${firebaseUser.email}.`
            )}
          </p>
          {error && <p className="mt-3 rounded-lg bg-rose-900/40 p-2.5 text-xs text-rose-200">{error}</p>}
          {info && <p className="mt-3 rounded-lg bg-emerald-900/40 p-2.5 text-xs text-emerald-200">{info}</p>}
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await refreshProfile();
                } catch (err) {
                  setError(getFriendlyBnError(err, lang));
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#064E3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              {tr(lang, 'যাচাই করেছি — আবার দেখুন', 'I Verified — Check Status')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await resendVerification();
                  setInfo(tr(lang, 'পুনরায় ভেরিফিকেশন ইমেইল পাঠানো হয়েছে।', 'Verification email resent.'));
                } catch (err) {
                  setError(getFriendlyBnError(err, lang));
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full rounded-lg border border-slate-600 px-4 py-2.5 text-sm text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              {tr(lang, 'ইমেইল পুনরায় পাঠান', 'Resend Verification Email')}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              {tr(lang, 'লগআউট', 'Sign Out')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Gate 2: Authenticated & verified but profile loading
  if (firebaseUser && (profileLoading || !profile)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1729] text-white p-6">
        <div className="text-center space-y-3">
          <div className="mx-auto h-10 w-10 rounded-full border-2 border-[#D4AF37] border-t-transparent animate-spin" />
          <p className="text-sm text-slate-300">
            {tr(lang, 'অ্যাকাউন্টের অনুমতি যাচাই করা হচ্ছে...', 'Verifying account permissions...')}
          </p>
        </div>
      </div>
    );
  }

  // Gate 3: Pending / Rejected / Suspended users strictly blocked from viewing company data
  if (firebaseUser && profile && profile.status !== UserStatus.APPROVED) {
    const isPending = profile.status === UserStatus.PENDING;
    const isRejected = profile.status === UserStatus.REJECTED;
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1729] p-4">
        <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#11223C] p-8 text-center text-white shadow-xl">
          <div
            className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${
              isPending
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {isPending ? <Clock className="h-7 w-7" /> : <Ban className="h-7 w-7" />}
          </div>
          <h2 className="text-xl font-bold">
            {isPending
              ? tr(lang, 'অ্যাকাউন্ট অনুমোদন অপেক্ষমাণ', 'Account Pending Approval')
              : isRejected
                ? tr(lang, 'অ্যাকাউন্ট প্রত্যাখ্যাত হয়েছে', 'Account Rejected')
                : tr(lang, 'অ্যাকাউন্ট স্থগিত করা হয়েছে', 'Account Suspended')}
          </h2>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed">
            {isPending
              ? tr(
                  lang,
                  'আপনার নিবন্ধন সফলভাবে গৃহীত হয়েছে। নিরাপত্তা নীতি অনুযায়ী Super Admin বা Admin অনুমোদন না করা পর্যন্ত কোম্পানির ইনভেন্টরি ও রিপোর্ট দেখা যাবে না।',
                  'Your registration is received. Per company security policy, inventory data remains locked until an Admin approves your account.'
                )
              : tr(
                  lang,
                  'এই অ্যাকাউন্টের অ্যাক্সেস সীমিত করা হয়েছে। অনুগ্রহ করে আপনার অ্যাডমিনের সাথে যোগাযোগ করুন।',
                  'Access for this account is currently restricted. Please contact your administrator.'
                )}
          </p>
          <div className="mt-5 rounded-lg bg-[#0B1729] p-3.5 text-left text-xs text-slate-300 space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">{tr(lang, 'নাম', 'Name')}:</span>
              <span className="font-medium text-white truncate">{profile.fullName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">{tr(lang, 'ইমেইল', 'Email')}:</span>
              <span className="font-mono truncate">{profile.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">{tr(lang, 'আবেদিত রোল', 'Requested Role')}:</span>
              <span>{ROLE_LABELS[profile.requestedRole || UserRole.STAFF][lang]}</span>
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#064E3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#043B2D] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              {tr(lang, 'স্ট্যাটাস রিফ্রেশ করুন', 'Refresh Status')}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 px-4 py-2.5 text-sm text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              {tr(lang, 'অন্য অ্যাকাউন্ট দিয়ে লগইন', 'Sign Out')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#0B1729]">
      {/* Left Brand Showcase */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between p-10 overflow-hidden text-white">
        <img
          src={HARBOR_BG}
          alt="SAN MARINE SURVEY & INSPECTION Maritime Operations"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1729] via-[#0B1729]/70 to-[#064E3B]/45" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={APP_ICON}
              alt="SMSI INVENTORY PRO"
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-xl object-cover ring-1 ring-[#D4AF37]/40"
            />
            <div>
              <div className="text-lg font-bold tracking-tight text-white">
                {COMPANY_INFO.appName}
              </div>
              <div className="text-xs text-[#D4AF37] tracking-wide">
                {COMPANY_INFO.companyName}
              </div>
            </div>
          </div>
          <PWAInstallButton compact />
        </div>

        <div className="relative z-10 max-w-xl space-y-5">
          <h1 className="text-4xl font-bold leading-tight text-white text-balance">
            {tr(
              lang,
              'স্মার্ট ইনভেন্টরি। নিরাপদ রেকর্ড। পূর্ণ নিয়ন্ত্রণ।',
              'Smart Inventory. Secure Records. Complete Control.'
            )}
          </h1>
          <p className="text-base text-slate-200 leading-relaxed">
            {tr(
              lang,
              'SAN MARINE SURVEY & INSPECTION-এর কেন্দ্রীয় ক্লাউড স্টক, ভেসেল ও ঘাট বিতরণ, মাল্টি-ইউনিট হিসাব, চালান এবং অডিট ম্যানেজমেন্ট সিস্টেম।',
              'Centralized cloud inventory, mother vessel & ghat distribution, exact multi-unit control, A4 challans, and immutable audit trail.'
            )}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
              {tr(lang, 'রোল-ভিত্তিক নিরাপত্তা', 'Role-Based Security')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Anchor className="h-4 w-4 text-[#D4AF37]" />
              {tr(lang, 'রিয়েল-টাইম ক্লাউড সিঙ্ক', 'Real-Time Cloud Sync')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-[#D4AF37]" />
              {tr(lang, 'অপরিবর্তনীয় অডিট লগ', 'Immutable Audit Log')}
            </span>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-300/80 border-t border-white/15 pt-4">
          <span>© {new Date().getFullYear()} {COMPANY_INFO.companyName}</span>
          <span>{COMPANY_INFO.currency} · {COMPANY_INFO.timezone}</span>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-white dark:bg-[#0E1B2E] px-6 py-8 sm:px-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img
              src={APP_ICON}
              alt="SMSI INVENTORY PRO"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg object-cover"
            />
            <span className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
              {COMPANY_INFO.appName}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                EN
              </button>
            </div>
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
          </div>
        </div>

        <div className="my-auto py-8 w-full max-w-md mx-auto">
          <div className="mb-6">
            <p className="text-xs font-medium text-[#0F766E] dark:text-teal-400">
              {COMPANY_INFO.companyName}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {mode === 'login'
                ? tr(lang, 'সিস্টেমে প্রবেশ করুন', 'Sign in to SMSI ERP')
                : tr(lang, 'নতুন অ্যাকাউন্ট আবেদন', 'Request Account Access')}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login'
                ? tr(lang, 'অনুমোদিত Google অথবা ইমেইল অ্যাকাউন্ট দিয়ে লগইন করুন।', 'Sign in with your authorized Google or email account.')
                : tr(lang, 'নিবন্ধনের পর অ্যাডমিন অনুমোদন করলে প্রবেশ করতে পারবেন।', 'After registration, an Admin must approve your account.')}
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogle()}
            className="w-full flex items-center justify-center gap-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors cursor-pointer disabled:opacity-60"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            {tr(lang, 'Google দিয়ে লগইন করুন (সুপারিশকৃত)', 'Continue with Google (Recommended)')}
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>{tr(lang, 'অথবা ইমেইল ও পাসওয়ার্ড', 'or email & password')}</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <div className="mb-4 grid grid-cols-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setInfo('');
              }}
              className={`rounded-md py-2 font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tr(lang, 'লগইন', 'Sign In')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setInfo('');
              }}
              className={`rounded-md py-2 font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tr(lang, 'নিবন্ধন (নতুন কর্মী)', 'Register')}
            </button>
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {tr(lang, 'পূর্ণ নাম *', 'Full Name *')}
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {tr(lang, 'এমপ্লয়ি আইডি (ঐচ্ছিক)', 'Employee ID')}
                    </label>
                    <input
                      type="text"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {tr(lang, 'মোবাইল নম্বর *', 'Mobile Number *')}
                    </label>
                    <input
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {tr(lang, 'পদবি *', 'Designation *')}
                    </label>
                    <input
                      type="text"
                      required
                      value={designation}
                      onChange={(e) => setDesignation(e.target.value)}
                      placeholder={tr(lang, 'যেমন: সার্ভেয়ার', 'e.g. Surveyor')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {tr(lang, 'আবেদিত রোল', 'Requested Role')}
                  </label>
                  <select
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none"
                  >
                    <option value={UserRole.STAFF}>{ROLE_LABELS[UserRole.STAFF][lang]}</option>
                    <option value={UserRole.SUPERVISOR}>{ROLE_LABELS[UserRole.SUPERVISOR][lang]}</option>
                    <option value={UserRole.VIEWER}>{ROLE_LABELS[UserRole.VIEWER][lang]}</option>
                    <option value={UserRole.ADMIN}>{ROLE_LABELS[UserRole.ADMIN][lang]}</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {tr(lang, 'ইমেইল অ্যাড্রেস *', 'Email Address *')}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {tr(lang, 'পাসওয়ার্ড *', 'Password *')}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-[#064E3B] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-900/30 p-3 text-xs text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}
            {info && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#064E3B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#043B2D] transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>
                {busy
                  ? tr(lang, 'অপেক্ষা করুন...', 'Please wait...')
                  : mode === 'login'
                    ? tr(lang, 'লগইন করুন', 'Sign In')
                    : tr(lang, 'নিবন্ধনের আবেদন পাঠান', 'Submit Registration')}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          {tr(
            lang,
            'অননুমোদিত প্রবেশ নিষিদ্ধ · সকল কার্যক্রম অডিট লগে সংরক্ষিত হয়',
            'Authorized access only · All actions are recorded in the audit log'
          )}
        </p>
      </div>
    </div>
  );
};
