import React, { useState } from 'react';
import {
  LayoutDashboard,
  Zap,
  ShoppingCart,
  ArrowUpRight,
  RotateCcw,
  ArrowLeftRight,
  Boxes,
  ClipboardCheck,
  AlertOctagon,
  Database,
  FileBarChart2,
  QrCode,
  CheckSquare,
  Users,
  Bell,
  History,
  HardDriveDownload,
  Settings,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Waves,
  LogOut,
  WifiOff,
  RefreshCw,
  Plus,
  Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { COMPANY_INFO, NAV_LABELS, ROLE_LABELS, canPerform, tr } from '../i18n/translations';
import { APP_VERSION, COMPANIES, CompanyFilter, NavRoute, ThemeMode } from '../types/erp';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus, useSWUpdate } from '../hooks/usePWA';

const APP_ICON = '/src/assets/images/smsi_app_icon_1797755414502.jpg';

interface NavDef {
  id: NavRoute;
  icon: React.FC<{ className?: string }>;
  minRole: 'viewer' | 'staff' | 'supervisor' | 'admin' | 'super_admin';
  group: 'core' | 'ops' | 'admin';
}

const NAV_ITEMS: NavDef[] = [
  { id: 'dashboard', icon: LayoutDashboard, minRole: 'viewer', group: 'core' },
  { id: 'quick_entry', icon: Zap, minRole: 'staff', group: 'core' },
  { id: 'purchase', icon: ShoppingCart, minRole: 'staff', group: 'core' },
  { id: 'issue', icon: ArrowUpRight, minRole: 'staff', group: 'core' },
  { id: 'return', icon: RotateCcw, minRole: 'staff', group: 'core' },
  { id: 'transfer', icon: ArrowLeftRight, minRole: 'staff', group: 'core' },
  { id: 'inventory', icon: Boxes, minRole: 'viewer', group: 'ops' },
  { id: 'verification', icon: ClipboardCheck, minRole: 'staff', group: 'ops' },
  { id: 'damage', icon: AlertOctagon, minRole: 'staff', group: 'ops' },
  { id: 'qr_center', icon: QrCode, minRole: 'viewer', group: 'ops' },
  { id: 'master_data', icon: Database, minRole: 'viewer', group: 'ops' },
  { id: 'reports', icon: FileBarChart2, minRole: 'viewer', group: 'ops' },
  { id: 'approvals', icon: CheckSquare, minRole: 'admin', group: 'admin' },
  { id: 'users', icon: Users, minRole: 'admin', group: 'admin' },
  { id: 'notifications', icon: Bell, minRole: 'viewer', group: 'admin' },
  { id: 'audit_log', icon: History, minRole: 'supervisor', group: 'admin' },
  { id: 'backup', icon: HardDriveDownload, minRole: 'admin', group: 'admin' },
  { id: 'settings', icon: Settings, minRole: 'viewer', group: 'admin' },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, signOut } = useAuth();
  const {
    activeRoute,
    setActiveRoute,
    lang,
    setLang,
    theme,
    setTheme,
    activeCompany,
    setActiveCompany,
    notifications,
    verifications,
    correctionRequests,
    allUsers,
    offlineDrafts,
    hasUnsavedForm,
    toasts,
    dismissToast,
  } = useERP();

  const isOnline = useOnlineStatus();
  const { updateAvailable, applyUpdate, dismissUpdate } = useSWUpdate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLogoutWarn, setShowLogoutWarn] = useState(false);

  const SIMPLE_NAV_IDS: NavRoute[] = [
    'dashboard',
    'quick_entry',
    'inventory',
    'purchase',
    'issue',
    'reports',
    'users',
    'settings',
  ];

  const [showMoreTools, setShowMoreTools] = useState(() => !SIMPLE_NAV_IDS.includes(activeRoute));

  const visibleNav = NAV_ITEMS.filter((n) => canPerform(profile?.role, n.minRole));
  const simpleNav = SIMPLE_NAV_IDS.map((id) => visibleNav.find((n) => n.id === id)).filter(
    Boolean
  ) as NavDef[];
  const moreNav = visibleNav.filter((n) => !SIMPLE_NAV_IDS.includes(n.id));
  const isMoreRouteActive = moreNav.some((n) => n.id === activeRoute);

  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const pendingApprovalCount =
    verifications.filter((v) => v.status === 'pending').length +
    correctionRequests.filter((c) => c.status === 'pending').length;
  const pendingUsersCount = allUsers.filter((u) => u.status === 'pending').length;
  const unsyncedCount = offlineDrafts.filter((d) => d.status !== 'synced').length;

  const handleNavClick = (id: NavRoute) => {
    setActiveRoute(id);
    setMobileMenuOpen(false);
  };

  const handleSignOutClick = () => {
    if (unsyncedCount > 0 || hasUnsavedForm) {
      setShowLogoutWarn(true);
    } else {
      void signOut();
    }
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'maritime'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  };

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'maritime' ? Waves : Sun;

  const renderBadgeCount = (id: NavRoute) => {
    if (id === 'notifications' && unreadNotifCount > 0) return unreadNotifCount;
    if (id === 'approvals' && pendingApprovalCount > 0) return pendingApprovalCount;
    if (id === 'users' && pendingUsersCount > 0) return pendingUsersCount;
    return 0;
  };

  const renderUserAvatar = (sizeClass: string) => {
    if (profile?.photoUrl) {
      return (
        <img
          src={profile.photoUrl}
          alt={profile.fullName || 'User'}
          referrerPolicy="no-referrer"
          className={`${sizeClass} rounded-lg object-cover shrink-0 ring-1 ring-[#D4AF37]/40`}
        />
      );
    }
    const initials = (profile?.fullName || 'U')
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s.charAt(0).toUpperCase())
      .join('');
    return (
      <div
        className={`${sizeClass} rounded-lg bg-[#0F766E] text-white flex items-center justify-center text-xs font-bold shrink-0 ring-1 ring-[#D4AF37]/30`}
      >
        {initials || 'U'}
      </div>
    );
  };

  const renderNavBtn = (item: NavDef, isMobile = false) => {
    const Icon = item.icon;
    const active = activeRoute === item.id;
    const count = renderBadgeCount(item.id);
    const label =
      item.id === 'quick_entry'
        ? tr(lang, 'সহজ এন্ট্রি', 'Simple Entry')
        : NAV_LABELS[item.id][lang];
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavClick(item.id)}
        title={!isMobile && collapsed ? label : undefined}
        className={`w-full flex items-center gap-3 px-3 ${
          isMobile ? 'py-2.5' : 'py-2.5'
        } rounded-lg text-sm font-medium transition-colors cursor-pointer ${
          active
            ? 'bg-[#064E3B] text-white shadow-sm ring-1 ring-[#D4AF37]/25'
            : 'text-slate-300 hover:bg-white/8 hover:text-white'
        }`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#D4AF37]' : 'text-slate-400'}`}
        />
        {(isMobile || !collapsed) && (
          <>
            <span className="truncate flex-1 text-left">{label}</span>
            {count > 0 && (
              <span className="text-xs font-mono tabular-nums text-[#D4AF37] font-semibold">
                {count}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--app-bg)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 bg-[var(--sidebar-bg)] text-slate-200 border-r border-white/8 transition-[width] duration-200 sticky top-0 h-screen ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <div className="flex items-center justify-between px-4 h-16 border-b border-white/8 shrink-0">
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="flex items-center gap-3 min-w-0 cursor-pointer text-left"
          >
            <img
              src={APP_ICON}
              alt="SMSI"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg object-cover shrink-0 ring-1 ring-[#D4AF37]/45"
            />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-white truncate leading-tight">
                  SMSI Inventory
                </div>
                <div className="text-[11px] text-[#D4AF37]/90 truncate">
                  Pro ERP · v{APP_VERSION}
                </div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={tr(lang, 'সাইডবার ছোট/বড় করুন', 'Toggle Sidebar')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {simpleNav.map((item) => renderNavBtn(item))}

          {moreNav.length > 0 && (
            <div className="pt-3 mt-3 border-t border-white/8 space-y-1">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => setShowMoreTools(!showMoreTools)}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  <span>{tr(lang, 'আরও টুলস', 'More Tools')}</span>
                  <span className="text-[11px]">
                    {showMoreTools || isMoreRouteActive ? '−' : '+'}
                  </span>
                </button>
              )}
              {(showMoreTools || isMoreRouteActive || collapsed) &&
                moreNav.map((item) => renderNavBtn(item))}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-white/8 shrink-0 space-y-2.5 bg-[var(--sidebar-surface)]/40">
          {!collapsed && <PWAInstallButton compact className="w-full" />}
          <div className="flex items-center gap-2.5 px-1 py-0.5">
            {renderUserAvatar('h-9 w-9')}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {profile?.fullName}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {profile?.role ? ROLE_LABELS[profile.role][lang] : ''}
                  {profile?.designation ? ` · ${profile.designation}` : ''}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={handleSignOutClick}
              title={tr(lang, 'লগআউট', 'Sign Out')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-[#0D1A2D]/95 backdrop-blur-md border-b border-[var(--border-subtle)] px-4 lg:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2 text-sm">
              <span className="hidden md:inline text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
                {activeCompany === 'all'
                  ? COMPANY_INFO.groupName
                  : COMPANIES[activeCompany].name}
              </span>
              <span className="hidden md:inline text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
              <h1 className="text-base font-bold text-slate-900 dark:text-white truncate leading-tight whitespace-nowrap">
                {NAV_LABELS[activeRoute][lang]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 px-2 py-1 whitespace-nowrap">
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'অফলাইন', 'Offline')}</span>
              </span>
            )}
            {unsyncedCount > 0 && (
              <button
                type="button"
                onClick={() => handleNavClick('settings')}
                className="text-xs font-medium text-amber-700 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tr(lang, `${unsyncedCount} ড্রাফট`, `${unsyncedCount} Drafts`)}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              title={tr(lang, 'থিম পরিবর্তন (Light/Dark/Maritime)', 'Switch Theme')}
              className="p-2 rounded-lg border border-[var(--border-subtle)] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('notifications')}
              title={tr(lang, 'বিজ্ঞপ্তি', 'Notifications')}
              className="relative p-2 rounded-lg border border-[var(--border-subtle)] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white tabular-nums">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              title={profile?.fullName}
              className="hidden sm:flex items-center gap-2.5 pl-2 ml-1 border-l border-[var(--border-subtle)] cursor-pointer shrink-0"
            >
              {renderUserAvatar('h-8 w-8')}
              <div className="hidden xl:block text-left max-w-[160px]">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate leading-tight">
                  {profile?.fullName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                  {profile?.role ? ROLE_LABELS[profile.role][lang] : ''}
                </div>
              </div>
            </button>
            <div className="hidden sm:block lg:hidden">
              <PWAInstallButton compact />
            </div>
          </div>
        </header>

        {/* Safe App Update Banner (Never drops unsaved form data!) */}
        {updateAvailable && (
          <div className="no-print bg-[#064E3B] text-white px-4 lg:px-7 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {hasUnsavedForm
                ? tr(
                    lang,
                    'নতুন সংস্করণ পাওয়া গেছে! আপনার অসমাপ্ত ফর্ম সংরক্ষণ করে আপডেট করুন।',
                    'New app version available! Save your unsaved entry before updating.'
                  )
                : tr(
                    lang,
                    'নতুন সংস্করণ প্রস্তুত আছে। আপডেট করতে রিলোড করুন (কোনো ডেটা হারাবে না)।',
                    'A new version is ready. Update now without losing any cloud data.'
                  )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (hasUnsavedForm) return;
                  void applyUpdate();
                }}
                disabled={hasUnsavedForm}
                className="inline-flex items-center gap-1 rounded bg-[#D4AF37] px-3 py-1 font-semibold text-[#0B1729] hover:bg-[#c59f2a] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {tr(lang, 'আপডেট করুন', 'Update Now')}
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                className="px-2 py-1 text-slate-200 hover:text-white cursor-pointer whitespace-nowrap"
              >
                {tr(lang, 'পরে', 'Later')}
              </button>
            </div>
          </div>
        )}

        {/* Global Two-Company Context Bar */}
        <div className="no-print border-b border-[var(--border-subtle)] bg-slate-50/90 dark:bg-[#0B1729]/90 px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Building2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="font-medium hidden sm:inline">
              {tr(lang, 'হিসাব দেখছেন:', 'Viewing Company:')}
            </span>
            <span
              className={`font-semibold truncate max-w-[200px] sm:max-w-none ${
                activeCompany === 'smsi'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : activeCompany === 'seaquant'
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {activeCompany === 'all'
                ? tr(lang, 'উভয় কোম্পানি (একসাথে)', 'All Companies Combined')
                : COMPANIES[activeCompany].name}
            </span>
          </div>

          <div
            role="tablist"
            aria-label={tr(lang, 'কোম্পানি পরিবর্তন', 'Switch Company')}
            className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] p-0.5 text-xs"
          >
            {(
              [
                {
                  id: 'all' as CompanyFilter,
                  label: tr(lang, 'সব', 'All'),
                  activeCls: 'bg-[#081220] text-[#D4AF37]',
                },
                {
                  id: 'smsi' as CompanyFilter,
                  label: tr(lang, 'স্যান মেরিন', 'San Marine'),
                  activeCls: 'bg-[#064E3B] text-white',
                },
                {
                  id: 'seaquant' as CompanyFilter,
                  label: tr(lang, 'সিকোয়ান্ট', 'Seaquant'),
                  activeCls: 'bg-[#0C4A6E] text-white',
                },
              ] as const
            ).map((opt) => {
              const active = activeCompany === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCompany(opt.id)}
                  className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? opt.activeCls
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Viewport Content */}
        <main className="flex-1 p-4 lg:p-7 pb-24 lg:pb-10 max-w-[1600px] w-full mx-auto animate-erp-in">
          {children}
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[82vw] h-full bg-[#0B1729] text-slate-200 flex flex-col">
            <div className="flex items-center justify-between px-4 h-16 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <img
                  src={APP_ICON}
                  alt="SMSI"
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-lg object-cover"
                />
                <div>
                  <div className="text-sm font-bold text-white">SMSI INVENTORY</div>
                  <div className="text-[11px] text-[#D4AF37]">PRO · v{APP_VERSION}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {simpleNav.map((item) => renderNavBtn(item, true))}
              {moreNav.length > 0 && (
                <div className="pt-3 mt-3 border-t border-white/10 space-y-1">
                  <button
                    type="button"
                    onClick={() => setShowMoreTools(!showMoreTools)}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                  >
                    <span>{tr(lang, 'আরও টুলস', 'More Tools')}</span>
                    <span>{showMoreTools || isMoreRouteActive ? '−' : '+'}</span>
                  </button>
                  {(showMoreTools || isMoreRouteActive) &&
                    moreNav.map((item) => renderNavBtn(item, true))}
                </div>
              )}
            </nav>
            <div className="p-3 border-t border-white/10 space-y-2.5">
              <PWAInstallButton className="w-full" />
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{profile?.fullName}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {profile?.role ? ROLE_LABELS[profile.role][lang] : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOutClick}
                  className="px-3 py-1.5 rounded-lg bg-rose-900/40 text-xs font-medium text-rose-200 cursor-pointer"
                >
                  {tr(lang, 'লগআউট', 'Logout')}
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Bottom Navigation (5 ergonomic thumb-zone items, <= 15% viewport height) */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 pb-safe bg-white/95 dark:bg-[#0E1B2E]/95 backdrop-blur-md border-t border-[var(--border-subtle)] grid grid-cols-5 items-center">
        {[
          { id: 'dashboard' as NavRoute, icon: LayoutDashboard, label: tr(lang, 'হোম', 'Home') },
          { id: 'inventory' as NavRoute, icon: Boxes, label: tr(lang, 'স্টক', 'Stock') },
          { id: 'quick_entry' as NavRoute, icon: Plus, label: tr(lang, 'এন্ট্রি', 'Add'), isFab: true },
          { id: 'reports' as NavRoute, icon: FileBarChart2, label: tr(lang, 'রিপোর্ট', 'Reports') },
          { id: 'settings' as NavRoute, icon: Settings, label: tr(lang, 'সেটিংস', 'Settings') },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeRoute === tab.id;
          if (tab.isFab) {
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavClick(tab.id)}
                className="flex flex-col items-center justify-center cursor-pointer -mt-4"
              >
                <span className="h-12 w-12 rounded-full bg-[#064E3B] text-white shadow-lg flex items-center justify-center ring-4 ring-white dark:ring-[#0E1B2E]">
                  <Icon className="h-6 w-6 text-[#D4AF37]" />
                </span>
              </button>
            );
          }
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleNavClick(tab.id)}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] cursor-pointer ${
                active ? 'text-[#064E3B] dark:text-[#D4AF37]' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[11px] font-medium mt-0.5 leading-none">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Unsaved Draft Warning on Logout */}
      {showLogoutWarn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0E1B2E] border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {tr(lang, 'অসংরক্ষিত এন্ট্রি রয়েছে', 'Unsaved Entries Detected')}
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {tr(
                lang,
                `আপনার ${unsyncedCount}টি অফলাইন ড্রাফট বা অসমাপ্ত ফর্ম আছে। আপনার অফলাইন ড্রাফট IndexedDB-তে সুরক্ষিত থাকবে। তবুও কি লগআউট করতে চান?`,
                `You have ${unsyncedCount} offline draft(s) or an unsaved form. Offline drafts remain safe in IndexedDB. Sign out anyway?`
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLogoutWarn(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
              >
                {tr(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutWarn(false);
                  void signOut();
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 text-sm font-medium text-white hover:bg-rose-700 cursor-pointer"
              >
                {tr(lang, 'লগআউট করুন', 'Sign Out')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="no-print fixed bottom-20 lg:bottom-6 right-4 z-50 space-y-2 max-w-sm w-[calc(100vw-2rem)]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-start justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium shadow-lg border ${
              t.type === 'success'
                ? 'bg-[#064E3B] border-emerald-700 text-white'
                : t.type === 'error'
                  ? 'bg-rose-700 border-rose-600 text-white'
                  : t.type === 'warning'
                    ? 'bg-amber-600 border-amber-500 text-white'
                    : 'bg-[#0B1729] border-slate-700 text-white'
            }`}
          >
            <span className="leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-white/80 hover:text-white cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
