export enum UserRole {
  SUPER_ADMIN = 'super_admin',
  ADMIN = 'admin',
  SUPERVISOR = 'supervisor',
  STAFF = 'staff',
  VIEWER = 'viewer',
}

export enum UserStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

export enum MasterType {
  CATEGORY = 'category',
  VESSEL = 'vessel',
  GHAT = 'ghat',
  WAREHOUSE = 'warehouse',
  OFFICE = 'office',
  SUPPLIER = 'supplier',
  SHOP = 'shop',
  EMPLOYEE = 'employee',
  RECIPIENT = 'recipient',
  DEPARTMENT = 'department',
}

export enum TxType {
  OPENING = 'opening',
  PURCHASE = 'purchase',
  ISSUE = 'issue',
  RETURN = 'return',
  TRANSFER = 'transfer',
  DAMAGE = 'damage',
  LOST = 'lost',
  UNUSABLE = 'unusable',
  CONSUMED = 'consumed',
  WRITE_OFF = 'write_off',
  ADJUSTMENT = 'adjustment',
  REVERSAL = 'reversal',
}

export enum TxStatus {
  POSTED = 'posted',
  PENDING_APPROVAL = 'pending_approval',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  REVERSED = 'reversed',
}

export type AppLanguage = 'bn' | 'en';
export type ThemeMode = 'light' | 'dark' | 'maritime';

export type CompanyId = 'smsi' | 'seaquant';
export type CompanyFilter = 'all' | CompanyId;

export interface CompanyMeta {
  id: CompanyId;
  code: string;
  name: string;
  shortName: string;
  nameBn: string;
  shortNameBn: string;
  taglineBn: string;
  taglineEn: string;
  accentHex: string;
  secondaryHex: string;
  textClass: string;
  activeBtnClass: string;
  dotColorClass: string;
}

export const COMPANIES: Record<CompanyId, CompanyMeta> = {
  smsi: {
    id: 'smsi',
    code: 'SMSI',
    name: 'San Marine Survey & Inspection',
    shortName: 'San Marine',
    nameBn: 'স্যান মেরিন সার্ভে অ্যান্ড ইন্সপেকশন',
    shortNameBn: 'স্যান মেরিন',
    taglineBn: 'স্যান মেরিনের সকল মালামাল, ক্রয় ও বিতরণ হিসাব',
    taglineEn: 'Dedicated inventory, purchases & issues for San Marine',
    accentHex: '#064E3B',
    secondaryHex: '#D4AF37',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    activeBtnClass: 'bg-[#064E3B] text-white border-[#064E3B]',
    dotColorClass: 'bg-emerald-600',
  },
  seaquant: {
    id: 'seaquant',
    code: 'SQMS',
    name: 'Seaquant Marine Services',
    shortName: 'Seaquant',
    nameBn: 'সিকোয়ান্ট মেরিন সার্ভিসেস',
    shortNameBn: 'সিকোয়ান্ট',
    taglineBn: 'সিকোয়ান্ট মেরিনের সকল মালামাল, ক্রয় ও বিতরণ হিসাব',
    taglineEn: 'Dedicated inventory, purchases & issues for Seaquant Marine',
    accentHex: '#0C4A6E',
    secondaryHex: '#38BDF8',
    textClass: 'text-sky-700 dark:text-sky-400',
    activeBtnClass: 'bg-[#0C4A6E] text-white border-[#0C4A6E]',
    dotColorClass: 'bg-sky-600',
  },
};

export const COMPANY_LIST: CompanyMeta[] = [COMPANIES.smsi, COMPANIES.seaquant];

export type NavRoute =
  | 'dashboard'
  | 'quick_entry'
  | 'purchase'
  | 'issue'
  | 'return'
  | 'transfer'
  | 'inventory'
  | 'verification'
  | 'damage'
  | 'master_data'
  | 'reports'
  | 'qr_center'
  | 'approvals'
  | 'users'
  | 'notifications'
  | 'audit_log'
  | 'backup'
  | 'settings';

export interface UserProfile {
  uid: string;
  fullName: string;
  employeeId?: string;
  email: string;
  mobile?: string;
  designation?: string;
  requestedRole?: UserRole;
  role: UserRole;
  status: UserStatus;
  photoUrl?: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: unknown;
  approvalNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppSettings {
  companyName: string;
  tagline?: string;
  currency: string;
  timezone: string;
  defaultLanguage: AppLanguage;
  appVersion?: string;
  address?: string;
  phone?: string;
  email?: string;
  lowStockAlertEnabled?: boolean;
  lastBackupAt?: unknown;
  seededAt?: unknown;
  seededBy?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface MeasurementUnit {
  id: string;
  code: string;
  name: string;
  nameBn?: string;
  symbol: string;
  allowDecimals: boolean;
  isActive: boolean;
  isSystem?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MasterRecord {
  id: string;
  type: MasterType;
  code?: string;
  name: string;
  nameBn?: string;
  contact?: string;
  address?: string;
  notes?: string;
  isActive: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlternateUnitConversion {
  unitCode: string;
  factorToBase: number; // e.g., 1 BOX = 100 PCS -> factorToBase = 100
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  nameBn?: string;
  categoryId?: string;
  categoryName?: string;
  baseUnitCode: string;
  alternateUnits?: AlternateUnitConversion[];
  minStockScaled?: number;
  reorderLevelScaled?: number;
  isReturnable: boolean;
  barcode?: string;
  photoUrl?: string;
  description?: string;
  isActive: boolean;
  hasTransactions?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockBalance {
  id: string; // `${itemId}__${locationId}` (smsi) or `sq__${itemId}__${locationId}` (seaquant)
  companyId?: CompanyId;
  companyName?: string;
  itemId: string;
  itemCode?: string;
  itemName: string;
  unit: string;
  locationId: string;
  locationName: string;
  openingScaled?: number;
  purchasedScaled?: number;
  issuedScaled?: number;
  returnedGoodScaled?: number;
  returnedDamagedScaled?: number;
  transferInScaled?: number;
  transferOutScaled?: number;
  damagedScaled?: number;
  lostScaled?: number;
  consumedScaled?: number;
  adjustmentScaled?: number;
  usableScaled: number;
  damagedBucketScaled: number;
  outstandingReturnableScaled: number;
  version: number;
  updatedAt?: unknown;
}

export interface InventoryTransaction {
  id: string;
  txNumber: string;
  companyId?: CompanyId;
  companyName?: string;
  type: TxType;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  time?: string; // HH:mm
  invoiceNo?: string;
  challanNo?: string;
  refTxId?: string;
  itemId: string;
  itemCode?: string;
  itemName: string;
  categoryName?: string;
  unit: string; // always baseUnitCode
  enteredUnit?: string;
  enteredQtyScaled?: number;
  qtyScaled: number;
  conversionFactor?: number;
  unitPriceScaled?: number;
  totalAmountScaled?: number;
  sourceLocationId?: string;
  sourceLocationName?: string;
  destLocationId?: string;
  destLocationName?: string;
  supplierId?: string;
  supplierName?: string;
  recipientName?: string;
  vesselId?: string;
  vesselName?: string;
  ghatId?: string;
  ghatName?: string;
  departmentName?: string;
  purpose?: string;
  expectedReturnDate?: string;
  paymentStatus?: 'paid' | 'partial' | 'due';
  paymentMethod?: string;
  condition?: 'good' | 'used' | 'damaged' | 'unusable';
  attachmentUrl?: string;
  notes?: string;
  receiverAck?: string;
  status: TxStatus;
  isReturnable?: boolean;
  returnedQtyScaled?: number;
  reversedByTxId?: string;
  legacyRef?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockVerification {
  id: string;
  companyId?: CompanyId;
  companyName?: string;
  date: string;
  itemId: string;
  itemCode?: string;
  itemName: string;
  locationId: string;
  locationName: string;
  systemQtyScaled: number;
  physicalQtyScaled: number;
  diffQtyScaled: number;
  unit: string;
  reason?: string;
  verifiedBy: string;
  verifiedByName?: string;
  status: 'pending' | 'approved' | 'rejected';
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: unknown;
  adjustmentTxId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CorrectionRequest {
  id: string;
  txId: string;
  txNumber: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  requestedByName?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: unknown;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  titleEn?: string;
  message: string;
  messageEn?: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  targetRole?: string;
  targetUserId?: string;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  readBy?: string[];
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  prevValue?: string;
  newValue?: string;
  reason?: string;
  createdAt?: unknown;
}

export interface BackupLogEntry {
  id: string;
  type: 'manual_json' | 'xlsx_export' | 'restore' | 'legacy_import' | 'pre_restore';
  schemaVersion: string;
  recordCount: number;
  status: 'success' | 'failed';
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
}

export type OfflineSyncStatus =
  | 'draft'
  | 'pending_sync'
  | 'syncing'
  | 'synced'
  | 'failed'
  | 'conflict';

export interface OfflineDraft {
  id: string; // deterministic txId used as idempotency key
  userId: string;
  kind: 'purchase' | 'issue' | 'return' | 'transfer' | 'damage' | 'opening';
  payload: Record<string, unknown>;
  summary: string;
  status: OfflineSyncStatus;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
}

export const SUPER_ADMIN_EMAIL = 'nhhridoysmsi@gmail.com';
export const APP_VERSION = '2.1.0';
export const BACKUP_SCHEMA_VERSION = 'SMSI-ERP-2.0';
