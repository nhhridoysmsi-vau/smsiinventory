import {
  AlternateUnitConversion,
  AppLanguage,
  COMPANIES,
  CompanyId,
  CompanyMeta,
  MeasurementUnit,
} from '../types/erp';

export function normalizeCompanyId(companyId?: string | null): CompanyId {
  return companyId === 'seaquant' ? 'seaquant' : 'smsi';
}

export function getCompanyMeta(companyId?: string | null): CompanyMeta {
  return COMPANIES[normalizeCompanyId(companyId)];
}

// Exact scaled integer arithmetic (4 decimal places precision) to eliminate floating-point errors
export const QTY_SCALE = 10000;
export const MONEY_SCALE = 100;

export function scaleQty(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * QTY_SCALE);
}

export function unscaleQty(scaled?: number | null): number {
  if (typeof scaled !== 'number' || !Number.isFinite(scaled)) return 0;
  return scaled / QTY_SCALE;
}

export function scaleMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * MONEY_SCALE);
}

export function unscaleMoney(scaled?: number | null): number {
  if (typeof scaled !== 'number' || !Number.isFinite(scaled)) return 0;
  return scaled / MONEY_SCALE;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export function formatNumber(
  value: number,
  lang: AppLanguage = 'bn',
  maxDecimals = 4
): string {
  const cleaned = Math.abs(value) < 1e-9 ? 0 : value;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(cleaned);
  return lang === 'bn' ? toBnDigits(formatted) : formatted;
}

export function formatQty(
  scaledQty: number | undefined | null,
  unit: string,
  lang: AppLanguage = 'bn'
): string {
  const val = unscaleQty(scaledQty ?? 0);
  return `${formatNumber(val, lang, 4)} ${unit}`;
}

export function formatBDT(scaledAmount: number | undefined | null, lang: AppLanguage = 'bn'): string {
  const val = unscaleMoney(scaledAmount ?? 0);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(val) < 1e-9 ? 0 : val);
  return lang === 'bn' ? `৳ ${toBnDigits(formatted)}` : `৳ ${formatted}`;
}

export function formatBDTPlain(amount: number, lang: AppLanguage = 'bn'): string {
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount) < 1e-9 ? 0 : amount);
  return lang === 'bn' ? `৳ ${toBnDigits(formatted)}` : `৳ ${formatted}`;
}

export function getConversionFactor(
  fromUnit: string,
  baseUnit: string,
  alternates?: AlternateUnitConversion[]
): number {
  if (fromUnit === baseUnit) return 1;
  const found = alternates?.find((a) => a.unitCode === fromUnit);
  if (found && found.factorToBase > 0) return found.factorToBase;
  return 1;
}

export function validateUnitDecimal(
  qty: number,
  unitCode: string,
  units: MeasurementUnit[]
): boolean {
  const u = units.find((x) => x.code === unitCode);
  if (!u) return true;
  if (!u.allowDecimals) {
    return Math.abs(qty - Math.round(qty)) < 1e-9;
  }
  return true;
}

export function getDhakaNow(): { date: string; time: string; display: string } {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const date = dateFmt.format(now);
  const time = timeFmt.format(now);
  return { date, time, display: `${date} ${time} (Asia/Dhaka)` };
}

export function formatDateTimeBn(value: unknown, lang: AppLanguage = 'bn'): string {
  if (!value) return '—';
  let d: Date | null = null;
  if (value instanceof Date) {
    d = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    d = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'number' || typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d) return '—';
  const str = new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
  return str;
}

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function makeTxNumber(typePrefix: string): string {
  const { date } = getDhakaNow();
  const compact = date.replace(/-/g, '').slice(2); // YYMMDD
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${typePrefix}-${compact}-${rand}`;
}

export function buildBalanceId(
  itemId: string,
  locationId: string,
  companyId?: CompanyId | null
): string {
  const co = normalizeCompanyId(companyId);
  if (co === 'seaquant') {
    const a = itemId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const b = locationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    return `sq__${a}__${b}`;
  }
  // Keep San Marine IDs identical to legacy docs so existing stock never breaks
  const a = itemId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56);
  const b = locationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56);
  return `${a}__${b}`;
}

/**
 * Resolves a freely typed place/store name (English or Bengali) to a safe,
 * deterministic ASCII Firestore location ID without forcing preset dropdowns.
 */
export function resolveLocationId(
  typedName: string,
  knownLocations: Array<{ id: string; name?: string; nameBn?: string }>
): string {
  const normalized = typedName.trim().toLowerCase();
  if (!normalized) return 'wh_main';

  const matched = knownLocations.find(
    (loc) =>
      loc.id.toLowerCase() === normalized ||
      (loc.name && loc.name.trim().toLowerCase() === normalized) ||
      (loc.nameBn && loc.nameBn.trim().toLowerCase() === normalized)
  );
  if (matched) return matched.id;

  const asciiSlug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);

  // Deterministic FNV-1a 32-bit hash handles Bengali/Unicode names cleanly
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16);

  return asciiSlug ? `loc_${asciiSlug}_${hex.slice(0, 6)}` : `loc_${hex}`;
}

export function isValidSafeUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const DEFAULT_SYSTEM_UNITS: Array<{
  code: string;
  name: string;
  nameBn: string;
  symbol: string;
  allowDecimals: boolean;
}> = [
  { code: 'KG', name: 'Kilogram', nameBn: 'কিলোগ্রাম', symbol: 'KG', allowDecimals: true },
  { code: 'G', name: 'Gram', nameBn: 'গ্রাম', symbol: 'G', allowDecimals: true },
  { code: 'TON', name: 'Metric Ton', nameBn: 'মেট্রিক টন', symbol: 'TON', allowDecimals: true },
  { code: 'PCS', name: 'Piece', nameBn: 'পিস', symbol: 'PCS', allowDecimals: false },
  { code: 'LTR', name: 'Liter', nameBn: 'লিটার', symbol: 'LTR', allowDecimals: true },
  { code: 'ML', name: 'Milliliter', nameBn: 'মিলিলিটার', symbol: 'ML', allowDecimals: true },
  { code: 'M', name: 'Meter', nameBn: 'মিটার', symbol: 'M', allowDecimals: true },
  { code: 'BOX', name: 'Box', nameBn: 'বক্স', symbol: 'BOX', allowDecimals: false },
  { code: 'PKT', name: 'Packet', nameBn: 'প্যাকেট', symbol: 'PKT', allowDecimals: false },
  { code: 'BAG', name: 'Bag', nameBn: 'ব্যাগ', symbol: 'BAG', allowDecimals: false },
  { code: 'ROLL', name: 'Roll', nameBn: 'রোল', symbol: 'ROLL', allowDecimals: false },
  { code: 'SET', name: 'Set', nameBn: 'সেট', symbol: 'SET', allowDecimals: false },
  { code: 'PAIR', name: 'Pair', nameBn: 'জোড়া', symbol: 'PAIR', allowDecimals: false },
  { code: 'DOZEN', name: 'Dozen', nameBn: 'ডজন', symbol: 'DZN', allowDecimals: false },
  { code: 'BTL', name: 'Bottle', nameBn: 'বোতল', symbol: 'BTL', allowDecimals: false },
  { code: 'BUNDLE', name: 'Bundle', nameBn: 'বান্ডিল', symbol: 'BNDL', allowDecimals: false },
];
