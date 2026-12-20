/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ERPProvider, useERP } from './context/ERPContext';
import { AuthScreen } from './components/AuthScreen';
import { AppShell } from './components/AppShell';
import { UserStatus } from './types/erp';

import { DashboardView } from './views/DashboardView';
import { QuickEntryView } from './views/QuickEntryView';
import { PurchaseView } from './views/PurchaseView';
import { IssueView } from './views/IssueView';
import { ReturnView } from './views/ReturnView';
import { TransferView } from './views/TransferView';
import { InventoryLedgerView } from './views/InventoryLedgerView';
import { VerificationView } from './views/VerificationView';
import { DamageView } from './views/DamageView';
import { MasterDataView } from './views/MasterDataView';
import { ReportsView } from './views/ReportsView';
import { QRCodeView } from './views/QRCodeView';
import { ApprovalsView, AuditLogView, NotificationsView, UsersView } from './views/AdminViews';
import { BackupView } from './views/BackupView';
import { SettingsView } from './views/SettingsView';

const ActiveWorkspace: React.FC = () => {
  const { activeRoute } = useERP();

  switch (activeRoute) {
    case 'dashboard':
      return <DashboardView />;
    case 'quick_entry':
      return <QuickEntryView />;
    case 'purchase':
      return <PurchaseView />;
    case 'issue':
      return <IssueView />;
    case 'return':
      return <ReturnView />;
    case 'transfer':
      return <TransferView />;
    case 'inventory':
      return <InventoryLedgerView />;
    case 'verification':
      return <VerificationView />;
    case 'damage':
      return <DamageView />;
    case 'master_data':
      return <MasterDataView />;
    case 'reports':
      return <ReportsView />;
    case 'qr_center':
      return <QRCodeView />;
    case 'approvals':
      return <ApprovalsView />;
    case 'users':
      return <UsersView />;
    case 'notifications':
      return <NotificationsView />;
    case 'audit_log':
      return <AuditLogView />;
    case 'backup':
      return <BackupView />;
    case 'settings':
      return <SettingsView />;
    default:
      return <DashboardView />;
  }
};

const RootGate: React.FC = () => {
  const { authReady, firebaseUser, profile, emailNotVerified } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1729] text-white">
        <div className="text-center space-y-3">
          <div className="mx-auto h-10 w-10 rounded-full border-2 border-[#D4AF37] border-t-transparent animate-spin" />
          <div className="text-sm font-medium text-slate-200">SMSI INVENTORY PRO লোড হচ্ছে...</div>
        </div>
      </div>
    );
  }

  const isFullyAuthorized =
    !!firebaseUser &&
    !emailNotVerified &&
    !!profile &&
    profile.status === UserStatus.APPROVED;

  if (!isFullyAuthorized) {
    return <AuthScreen />;
  }

  return (
    <AppShell>
      <ActiveWorkspace />
    </AppShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ERPProvider>
          <RootGate />
        </ERPProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
