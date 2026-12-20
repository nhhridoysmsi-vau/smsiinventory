import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, XCircle, Bell, Shield, Users, History, Search } from 'lucide-react';
import { db, getFriendlyBnError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useERP } from '../context/ERPContext';
import { canPerform, ROLE_LABELS, tr, USER_STATUS_LABELS } from '../i18n/translations';
import { TxStatus, TxType, UserProfile, UserRole, UserStatus } from '../types/erp';
import { formatDateTimeBn, formatQty, getDhakaNow } from '../utils/units';
import {
  approveVerificationAdjustment,
  logAudit,
  reversePostedTransaction,
} from '../services/inventoryEngine';

export const ApprovalsView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, verifications, correctionRequests, transactions, showToast } = useERP();
  const isAdmin = canPerform(profile?.role, 'admin');

  const pendingVers = verifications.filter((v) => v.status === 'pending');
  const pendingCorrs = correctionRequests.filter((c) => c.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h3 className="text-sm font-bold">{tr(lang, 'ফিজিক্যাল ভেরিফিকেশন অনুমোদন', 'Pending Stock Verifications')}</h3>
          <span className="text-xs font-mono text-slate-500">{pendingVers.length}</span>
        </div>
        {pendingVers.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">{tr(lang, 'কোনো অপেক্ষমাণ ভেরিফিকেশন নেই।', 'No pending verifications.')}</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {pendingVers.map((v) => (
              <div key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-sm">{v.itemName} · {v.locationName}</div>
                  <div className="text-slate-500">
                    {tr(lang, 'সিস্টেম:', 'System:')} {formatQty(v.systemQtyScaled, v.unit, lang)} →{' '}
                    {tr(lang, 'বাস্তব:', 'Physical:')} {formatQty(v.physicalQtyScaled, v.unit, lang)} ·{' '}
                    {v.reason || tr(lang, 'কারণ উল্লেখ নেই', 'No reason')}
                  </div>
                </div>
                {isAdmin && profile && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await approveVerificationAdjustment({ user: profile, verification: v, approve: true });
                          showToast('success', tr(lang, 'অনুমোদিত ও স্টক সমন্বয় হয়েছে।', 'Approved & adjusted.'));
                        } catch (err) {
                          showToast('error', getFriendlyBnError(err, lang));
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-3 py-1.5 text-white font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> {tr(lang, 'অনুমোদন', 'Approve')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await approveVerificationAdjustment({ user: profile, verification: v, approve: false });
                        showToast('info', tr(lang, 'প্রত্যাখ্যান করা হয়েছে।', 'Rejected.'));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1.5 text-rose-600 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" /> {tr(lang, 'প্রত্যাখ্যান', 'Reject')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h3 className="text-sm font-bold">{tr(lang, 'লেনদেন সংশোধন / রিভার্সাল আবেদন', 'Correction Requests')}</h3>
          <span className="text-xs font-mono text-slate-500">{pendingCorrs.length}</span>
        </div>
        {pendingCorrs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">{tr(lang, 'কোনো অপেক্ষমাণ সংশোধন আবেদন নেই।', 'No pending correction requests.')}</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {pendingCorrs.map((c) => (
              <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-sm font-mono">{c.txNumber}</div>
                  <div className="text-slate-600 dark:text-slate-400">{c.reason} · {c.requestedByName}</div>
                </div>
                {isAdmin && profile && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const target = transactions.find((t) => t.id === c.txId);
                          if (target && target.status !== TxStatus.REVERSED) {
                            await reversePostedTransaction({ user: profile, txRecord: target, reason: c.reason });
                          }
                          await updateDoc(doc(db, 'correctionRequests', c.id), {
                            status: 'approved',
                            reviewedBy: profile.uid,
                            reviewedByName: profile.fullName,
                            reviewedAt: serverTimestamp(),
                            updatedAt: serverTimestamp(),
                          });
                          showToast('success', tr(lang, 'সংশোধন অনুমোদিত ও রিভার্স সম্পন্ন।', 'Correction approved & reversed.'));
                        } catch (err) {
                          showToast('error', getFriendlyBnError(err, lang));
                        }
                      }}
                      className="rounded-lg bg-[#064E3B] px-3 py-1.5 text-white font-semibold cursor-pointer"
                    >
                      {tr(lang, 'অনুমোদন ও রিভার্স', 'Approve & Reverse')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'correctionRequests', c.id), {
                          status: 'rejected',
                          reviewedBy: profile.uid,
                          reviewedByName: profile.fullName,
                          reviewedAt: serverTimestamp(),
                          updatedAt: serverTimestamp(),
                        });
                        showToast('info', tr(lang, 'আবেদন প্রত্যাখ্যান করা হয়েছে।', 'Request rejected.'));
                      }}
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-rose-600 cursor-pointer"
                    >
                      {tr(lang, 'প্রত্যাখ্যান', 'Reject')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const UsersView: React.FC = () => {
  const { profile } = useAuth();
  const { lang, allUsers, showToast } = useERP();
  const isSuperAdmin = profile?.role === UserRole.SUPER_ADMIN;
  const isAdmin = canPerform(profile?.role, 'admin');

  const [tab, setTab] = useState<UserStatus>(UserStatus.PENDING);

  const filtered = useMemo(() => allUsers.filter((u) => u.status === tab), [allUsers, tab]);

  const updateUser = async (target: UserProfile, status: UserStatus, role: UserRole) => {
    if (!profile || !isAdmin) return;
    if (!isSuperAdmin && (role === UserRole.SUPER_ADMIN || role === UserRole.ADMIN || target.role === UserRole.SUPER_ADMIN)) {
      showToast('error', tr(lang, 'শুধুমাত্র Super Admin অ্যাডমিন রোল পরিবর্তন করতে পারবেন।', 'Only Super Admin can change Admin roles.'));
      return;
    }
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        status,
        role,
        approvedBy: profile.uid,
        approvedByName: profile.fullName,
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        user: profile,
        action: 'USER_STATUS_ROLE_CHANGED',
        entityType: 'user',
        entityId: target.uid,
        prevValue: `${target.status}/${target.role}`,
        newValue: `${status}/${role}`,
        summary: `ব্যবহারকারী পরিবর্তন: ${target.email} → ${status} (${role})`,
      });
      showToast('success', tr(lang, 'ব্যবহারকারীর অনুমতি হালনাগাদ হয়েছে।', 'User access updated.'));
    } catch (err) {
      showToast('error', getFriendlyBnError(err, lang));
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-8 text-center text-sm text-slate-500">
        {tr(lang, 'এই পেজটি শুধুমাত্র অ্যাডমিন ও সুপার অ্যাডমিনের জন্য।', 'Admin access required.')}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {Object.values(UserStatus).map((st) => {
          const count = allUsers.filter((u) => u.status === st).length;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setTab(st)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === st
                  ? 'bg-[#064E3B] text-white'
                  : 'bg-white dark:bg-[#0E1B2E] border border-[var(--border-subtle)] text-slate-700 dark:text-slate-300'
              }`}
            >
              {USER_STATUS_LABELS[st][lang]} ({count})
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium"><Users className="inline h-3.5 w-3.5 mr-1" />{tr(lang, 'ব্যবহারকারী', 'User')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'যোগাযোগ ও পদবি', 'Contact & Role')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'বর্তমান রোল', 'Role')}</th>
                <th className="px-4 py-3 text-right font-medium">{tr(lang, 'অনুমোদন / নিয়ন্ত্রণ', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.length === 0 ? (
                <tr><td colSpan={4} className="p-8 text-center text-xs text-slate-500">{tr(lang, 'এই তালিকায় কোনো ব্যবহারকারী নেই।', 'No users in this status.')}</td></tr>
              ) : (
                filtered.map((u) => (
                  <tr key={u.uid}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{u.fullName}</div>
                      <div className="text-xs font-mono text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      <div>{u.designation || '—'} · {u.mobile || '—'}</div>
                      {u.requestedRole && (
                        <div>{tr(lang, 'আবেদিত:', 'Requested:')} {ROLE_LABELS[u.requestedRole][lang]}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        disabled={u.role === UserRole.SUPER_ADMIN && !isSuperAdmin}
                        value={u.role}
                        onChange={(e) => void updateUser(u, u.status, e.target.value as UserRole)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] px-2.5 py-1.5 text-xs"
                      >
                        {Object.values(UserRole)
                          .filter((r) => isSuperAdmin || (r !== UserRole.SUPER_ADMIN && r !== UserRole.ADMIN))
                          .map((r) => (
                            <option key={r} value={r}>{ROLE_LABELS[r][lang]}</option>
                          ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                      {u.status !== UserStatus.APPROVED && (
                        <button
                          type="button"
                          onClick={() => void updateUser(u, UserStatus.APPROVED, u.requestedRole === UserRole.ADMIN && !isSuperAdmin ? UserRole.STAFF : (u.requestedRole || UserRole.STAFF))}
                          className="rounded-lg bg-[#064E3B] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          {tr(lang, 'অনুমোদন', 'Approve')}
                        </button>
                      )}
                      {u.status !== UserStatus.SUSPENDED && u.role !== UserRole.SUPER_ADMIN && (
                        <button
                          type="button"
                          onClick={() => void updateUser(u, UserStatus.SUSPENDED, u.role)}
                          className="rounded-lg border border-amber-400 px-2.5 py-1.5 text-xs text-amber-700 cursor-pointer"
                        >
                          {tr(lang, 'স্থগিত', 'Suspend')}
                        </button>
                      )}
                      {u.status === UserStatus.PENDING && (
                        <button
                          type="button"
                          onClick={() => void updateUser(u, UserStatus.REJECTED, UserRole.VIEWER)}
                          className="rounded-lg border border-rose-300 px-2.5 py-1.5 text-xs text-rose-600 cursor-pointer"
                        >
                          {tr(lang, 'প্রত্যাখ্যান', 'Reject')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5">
        <Shield className="h-4 w-4 text-[#064E3B] dark:text-[#D4AF37] shrink-0 mt-0.5" />
        <span>
          {tr(
            lang,
            'নিরাপত্তা নীতি: প্রতিটি রোল পরিবর্তন সরাসরি Firestore Security Rules দ্বারা যাচাই করা হয়। কোনো সাধারণ ব্যবহারকারী নিজেকে অ্যাডমিন বানাতে পারবেন না।',
            'Security Policy: Every role assignment is strictly enforced by Firestore Security Rules. Users cannot self-assign privileged roles.'
          )}
        </span>
      </div>
    </div>
  );
};

export const NotificationsView: React.FC = () => {
  const { lang, items, stockBalances, transactions, verifications, allUsers, notifications, setActiveRoute } = useERP();
  const today = getDhakaNow().date;

  // Dynamic live alerts derived strictly from real database state
  const liveAlerts = useMemo(() => {
    const out: Array<{ id: string; title: string; message: string; severity: 'critical' | 'warning' | 'info'; route: () => void }> = [];
    const stockMap = new Map<string, number>();
    stockBalances.forEach((b) => stockMap.set(b.itemId, (stockMap.get(b.itemId) || 0) + (b.usableScaled || 0)));

    for (const it of items.filter((i) => i.isActive)) {
      const avail = stockMap.get(it.id) || 0;
      if (avail <= 0) {
        out.push({
          id: `out_${it.id}`,
          title: tr(lang, `স্টক শেষ: ${it.name}`, `Out of Stock: ${it.name}`),
          message: tr(lang, `বর্তমান মজুদ ০ ${it.baseUnitCode}`, `Current stock is 0 ${it.baseUnitCode}`),
          severity: 'critical',
          route: () => setActiveRoute('purchase'),
        });
      } else if (it.reorderLevelScaled && avail <= it.reorderLevelScaled) {
        out.push({
          id: `low_${it.id}`,
          title: tr(lang, `লো-স্টক সতর্কতা: ${it.name}`, `Low Stock: ${it.name}`),
          message: `${formatQty(avail, it.baseUnitCode, lang)}`,
          severity: 'warning',
          route: () => setActiveRoute('purchase'),
        });
      }
    }

    const overdue = transactions.filter(
      (t) => t.type === TxType.ISSUE && t.status !== TxStatus.REVERSED && t.isReturnable && (t.returnedQtyScaled || 0) < t.qtyScaled && t.expectedReturnDate && t.expectedReturnDate < today
    );
    if (overdue.length > 0) {
      out.push({
        id: 'overdue_ret',
        title: tr(lang, `${overdue.length}টি ওভারডিউ রিটার্ন বাকি`, `${overdue.length} Overdue Return(s)`),
        message: tr(lang, 'ফেরতযোগ্য মালামালের নির্ধারিত সময় পার হয়েছে।', 'Returnable items have passed expected return date.'),
        severity: 'warning',
        route: () => setActiveRoute('return'),
      });
    }

    const pendVer = verifications.filter((v) => v.status === 'pending').length;
    if (pendVer > 0) {
      out.push({
        id: 'pend_ver',
        title: tr(lang, `${pendVer}টি ফিজিক্যাল ভেরিফিকেশন অনুমোদন অপেক্ষমাণ`, `${pendVer} Pending Stock Verification(s)`),
        message: tr(lang, 'অ্যাডমিন অনুমোদনের জন্য অপেক্ষমাণ।', 'Awaiting admin approval.'),
        severity: 'info',
        route: () => setActiveRoute('approvals'),
      });
    }

    const pendUsr = allUsers.filter((u) => u.status === UserStatus.PENDING).length;
    if (pendUsr > 0) {
      out.push({
        id: 'pend_usr',
        title: tr(lang, `${pendUsr}টি নতুন ইউজার অনুমোদন অপেক্ষমাণ`, `${pendUsr} Pending User Approval(s)`),
        message: tr(lang, 'ব্যবহারকারী ব্যবস্থাপনা পাতা থেকে অনুমোদন করুন।', 'Review in User Management.'),
        severity: 'info',
        route: () => setActiveRoute('users'),
      });
    }
    return out;
  }, [items, stockBalances, transactions, verifications, allUsers, lang, today, setActiveRoute]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center gap-2">
          <Bell className="h-4 w-4 text-[#064E3B] dark:text-[#D4AF37]" />
          <h3 className="text-sm font-bold">{tr(lang, 'লাইভ স্মার্ট সতর্কতা', 'Live Inventory Alerts')}</h3>
        </div>
        {liveAlerts.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">{tr(lang, 'সবকিছু স্বাভাবিক আছে! কোনো সতর্কতা নেই।', 'All clear! No active alerts.')}</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {liveAlerts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={a.route}
                className="w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div>
                  <div className={`text-sm font-semibold ${a.severity === 'critical' ? 'text-rose-600' : a.severity === 'warning' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
                    {a.title}
                  </div>
                  <div className="text-xs text-slate-500">{a.message}</div>
                </div>
                <span className="text-xs font-medium text-[#064E3B] dark:text-[#D4AF37] shrink-0">{tr(lang, 'দেখুন →', 'Open →')}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {notifications.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-sm font-bold">{tr(lang, 'সিস্টেম নোটিফিকেশন লগ', 'Notification Log')}</h3>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {notifications.map((n) => (
              <div key={n.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                <div>
                  <div className={`font-semibold ${n.isRead ? 'text-slate-500' : 'text-slate-900 dark:text-white'}`}>{n.title}</div>
                  <div className="text-slate-500">{n.message}</div>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updateDoc(doc(db, 'notifications', n.id), { isRead: true, updatedAt: serverTimestamp() });
                    }}
                    className="text-[#064E3B] dark:text-[#D4AF37] font-medium whitespace-nowrap cursor-pointer"
                  >
                    {tr(lang, 'পঠিত', 'Mark Read')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const AuditLogView: React.FC = () => {
  const { lang, auditLogs } = useERP();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.userName.toLowerCase().includes(q)
    );
  }, [auditLogs, search]);

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tr(lang, 'অ্যাকশন, ব্যবহারকারী বা বিবরণ খুঁজুন...', 'Search audit trail...')}
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-white dark:bg-[#0E1B2E] text-sm"
        />
      </div>

      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center gap-2">
          <History className="h-4 w-4 text-[#064E3B] dark:text-[#D4AF37]" />
          <h3 className="text-sm font-bold">{tr(lang, 'অপরিবর্তনীয় অডিট লগ (কেউ মুছতে বা বদলাতে পারে না)', 'Immutable Audit Log')}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'সময়', 'Time')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'ব্যবহারকারী ও রোল', 'User & Role')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'অ্যাকশন', 'Action')}</th>
                <th className="px-4 py-3 text-left font-medium">{tr(lang, 'বিবরণ', 'Summary')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.length === 0 ? (
                <tr><td colSpan={4} className="p-8 text-center text-slate-500">{tr(lang, 'কোনো অডিট রেকর্ড নেই।', 'No audit entries yet.')}</td></tr>
              ) : (
                filtered.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateTimeBn(a.createdAt, lang)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{a.userName}</div>
                      <div className="text-[11px] text-slate-500">{a.userRole}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#064E3B] dark:text-[#D4AF37] whitespace-nowrap">{a.action}</td>
                    <td className="px-4 py-3">{a.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
