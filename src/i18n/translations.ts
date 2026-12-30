import { AppLanguage, MasterType, NavRoute, TxStatus, TxType, UserRole, UserStatus } from '../types/erp';

export const COMPANY_INFO = {
  appName: 'SMSI INVENTORY PRO',
  companyName: 'SAN MARINE SURVEY & INSPECTION',
  groupName: 'San Marine & Seaquant Marine',
  groupNameBn: 'স্যান মেরিন ও সিকোয়ান্ট মেরিন',
  tagline: 'Smart Inventory. Secure Records. Complete Control.',
  taglineBn: 'স্মার্ট ইনভেন্টরি। নিরাপদ রেকর্ড। পূর্ণ নিয়ন্ত্রণ।',
  currency: 'BDT (৳)',
  timezone: 'Asia/Dhaka',
};

export const NAV_LABELS: Record<NavRoute, { bn: string; en: string }> = {
  dashboard: { bn: 'ড্যাশবোর্ড', en: 'Dashboard' },
  quick_entry: { bn: 'দ্রুত এন্ট্রি', en: 'Quick Entry' },
  purchase: { bn: 'ক্রয় / স্টক-ইন', en: 'Purchase' },
  issue: { bn: 'মালামাল ইস্যু', en: 'Material Issue' },
  return: { bn: 'মালামাল রিটার্ন', en: 'Material Return' },
  transfer: { bn: 'স্টক ট্রান্সফার', en: 'Stock Transfer' },
  inventory: { bn: 'ইনভেন্টরি ও লেজার', en: 'Inventory & Ledger' },
  verification: { bn: 'ফিজিক্যাল ভেরিফিকেশন', en: 'Physical Verification' },
  damage: { bn: 'ক্ষতিগ্রস্ত ও হারানো', en: 'Damage & Lost' },
  master_data: { bn: 'মাস্টার ডেটা', en: 'Master Data' },
  reports: { bn: 'রিপোর্ট ও এক্সপোর্ট', en: 'Reports & Export' },
  qr_center: { bn: 'QR কোড ও স্ক্যান', en: 'QR & Barcode' },
  approvals: { bn: 'অনুমোদন অপেক্ষমাণ', en: 'Pending Approvals' },
  users: { bn: 'ব্যবহারকারী ব্যবস্থাপনা', en: 'User Management' },
  notifications: { bn: 'বিজ্ঞপ্তি', en: 'Notifications' },
  audit_log: { bn: 'অডিট লগ', en: 'Audit Log' },
  backup: { bn: 'ব্যাকআপ ও ইমপোর্ট', en: 'Backup Center' },
  settings: { bn: 'সেটিংস ও গাইড', en: 'Settings & Guide' },
};

export const ROLE_LABELS: Record<UserRole, { bn: string; en: string }> = {
  [UserRole.SUPER_ADMIN]: { bn: 'সুপার অ্যাডমিন', en: 'Super Admin' },
  [UserRole.ADMIN]: { bn: 'অ্যাডমিন', en: 'Admin' },
  [UserRole.SUPERVISOR]: { bn: 'সুপারভাইজার', en: 'Supervisor' },
  [UserRole.STAFF]: { bn: 'স্টাফ', en: 'Staff' },
  [UserRole.VIEWER]: { bn: 'ভিউয়ার (শুধু দেখা)', en: 'Viewer' },
};

export const USER_STATUS_LABELS: Record<UserStatus, { bn: string; en: string }> = {
  [UserStatus.PENDING]: { bn: 'অনুমোদন অপেক্ষমাণ', en: 'Pending' },
  [UserStatus.APPROVED]: { bn: 'অনুমোদিত', en: 'Approved' },
  [UserStatus.REJECTED]: { bn: 'প্রত্যাখ্যাত', en: 'Rejected' },
  [UserStatus.SUSPENDED]: { bn: 'স্থগিত', en: 'Suspended' },
};

export const TX_TYPE_LABELS: Record<TxType, { bn: string; en: string }> = {
  [TxType.OPENING]: { bn: 'ওপেনিং স্টক', en: 'Opening Stock' },
  [TxType.PURCHASE]: { bn: 'ক্রয় (স্টক-ইন)', en: 'Purchase' },
  [TxType.ISSUE]: { bn: 'ইস্যু (বিতরণ)', en: 'Issue' },
  [TxType.RETURN]: { bn: 'রিটার্ন (ফেরত)', en: 'Return' },
  [TxType.TRANSFER]: { bn: 'ট্রান্সফার', en: 'Transfer' },
  [TxType.DAMAGE]: { bn: 'ক্ষতিগ্রস্ত', en: 'Damaged' },
  [TxType.LOST]: { bn: 'হারানো', en: 'Lost' },
  [TxType.UNUSABLE]: { bn: 'অব্যবহারযোগ্য', en: 'Unusable' },
  [TxType.CONSUMED]: { bn: 'ব্যবহৃত / শেষ', en: 'Consumed' },
  [TxType.WRITE_OFF]: { bn: 'রাইট-অফ', en: 'Write-off' },
  [TxType.ADJUSTMENT]: { bn: 'সমন্বয়', en: 'Adjustment' },
  [TxType.REVERSAL]: { bn: 'রিভার্সাল', en: 'Reversal' },
};

export const TX_STATUS_LABELS: Record<TxStatus, { bn: string; en: string }> = {
  [TxStatus.POSTED]: { bn: 'পোস্টকৃত', en: 'Posted' },
  [TxStatus.PENDING_APPROVAL]: { bn: 'অনুমোদন অপেক্ষমাণ', en: 'Pending' },
  [TxStatus.APPROVED]: { bn: 'অনুমোদিত', en: 'Approved' },
  [TxStatus.REJECTED]: { bn: 'প্রত্যাখ্যাত', en: 'Rejected' },
  [TxStatus.REVERSED]: { bn: 'রিভার্সকৃত', en: 'Reversed' },
};

export const MASTER_TYPE_LABELS: Record<MasterType, { bn: string; en: string }> = {
  [MasterType.CATEGORY]: { bn: 'ক্যাটাগরি', en: 'Categories' },
  [MasterType.VESSEL]: { bn: 'মাদার ভেসেল', en: 'Mother Vessels' },
  [MasterType.GHAT]: { bn: 'ঘাট', en: 'Ghats' },
  [MasterType.WAREHOUSE]: { bn: 'গুদাম / স্টোর', en: 'Warehouses' },
  [MasterType.OFFICE]: { bn: 'অফিস লোকেশন', en: 'Offices' },
  [MasterType.SUPPLIER]: { bn: 'সরবরাহকারী (সাপ্লায়ার)', en: 'Suppliers' },
  [MasterType.SHOP]: { bn: 'দোকান', en: 'Shops' },
  [MasterType.EMPLOYEE]: { bn: 'কর্মচারী', en: 'Employees' },
  [MasterType.RECIPIENT]: { bn: 'মালামাল গ্রহীতা', en: 'Recipients' },
  [MasterType.DEPARTMENT]: { bn: 'বিভাগ', en: 'Departments' },
};

export function tr(lang: AppLanguage, bn: string, en: string): string {
  return lang === 'bn' ? bn : en;
}

export function canPerform(
  role: UserRole | undefined,
  action: 'super_admin' | 'admin' | 'supervisor' | 'staff' | 'viewer'
): boolean {
  if (!role) return false;
  const rank: Record<UserRole, number> = {
    [UserRole.VIEWER]: 1,
    [UserRole.STAFF]: 2,
    [UserRole.SUPERVISOR]: 3,
    [UserRole.ADMIN]: 4,
    [UserRole.SUPER_ADMIN]: 5,
  };
  const needed: Record<string, number> = {
    viewer: 1,
    staff: 2,
    supervisor: 3,
    admin: 4,
    super_admin: 5,
  };
  return rank[role] >= needed[action];
}
