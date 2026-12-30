import * as XLSX from 'xlsx';
import {
  APP_VERSION,
  BACKUP_SCHEMA_VERSION,
  InventoryItem,
  InventoryTransaction,
  MasterRecord,
  MeasurementUnit,
  StockBalance,
  StockVerification,
  AuditLogEntry,
} from '../types/erp';
import { getCompanyMeta, getDhakaNow, unscaleMoney, unscaleQty } from '../utils/units';

export function exportRowsToXLSX(
  sheetName: string,
  rows: Record<string, string | number>[],
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportRowsToCSV(
  rows: Record<string, string | number>[],
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface FullBackupPayload {
  schemaVersion: string;
  appVersion: string;
  company: string;
  exportedAt: string;
  exportedBy: string;
  counts: Record<string, number>;
  data: {
    units: MeasurementUnit[];
    masterData: MasterRecord[];
    items: InventoryItem[];
    stockBalances: StockBalance[];
    transactions: InventoryTransaction[];
    verifications: StockVerification[];
    auditLogs: AuditLogEntry[];
  };
}

export function downloadJSONBackup(payload: FullBackupPayload, filePrefix = 'SMSI_BACKUP'): void {
  const { date, time } = getDhakaNow();
  const safeTime = time.replace(':', '');
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filePrefix}_${date}_${safeTime}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildFullBackupPayload(params: {
  exportedBy: string;
  units: MeasurementUnit[];
  masterData: MasterRecord[];
  items: InventoryItem[];
  stockBalances: StockBalance[];
  transactions: InventoryTransaction[];
  verifications: StockVerification[];
  auditLogs: AuditLogEntry[];
}): FullBackupPayload {
  const cleanTimestamps = <T extends object>(arr: T[]): T[] =>
    JSON.parse(JSON.stringify(arr));

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    company: 'San Marine Survey & Inspection / Seaquant Marine Services',
    exportedAt: new Date().toISOString(),
    exportedBy: params.exportedBy,
    counts: {
      units: params.units.length,
      masterData: params.masterData.length,
      items: params.items.length,
      stockBalances: params.stockBalances.length,
      transactions: params.transactions.length,
      verifications: params.verifications.length,
      auditLogs: params.auditLogs.length,
    },
    data: {
      units: cleanTimestamps(params.units),
      masterData: cleanTimestamps(params.masterData),
      items: cleanTimestamps(params.items),
      stockBalances: cleanTimestamps(params.stockBalances),
      transactions: cleanTimestamps(params.transactions),
      verifications: cleanTimestamps(params.verifications),
      auditLogs: cleanTimestamps(params.auditLogs),
    },
  };
}

export function mapTransactionRowsForExport(txs: InventoryTransaction[]) {
  return txs.map((t) => ({
    Date: t.date,
    Time: t.time || '',
    Company: getCompanyMeta(t.companyId).name,
    TxNumber: t.txNumber,
    Type: t.type,
    InvoiceOrChallan: t.invoiceNo || t.challanNo || '',
    ItemCode: t.itemCode || '',
    ItemName: t.itemName,
    Category: t.categoryName || '',
    Quantity: unscaleQty(t.qtyScaled),
    Unit: t.unit,
    Rate_BDT: unscaleMoney(t.unitPriceScaled),
    Amount_BDT: unscaleMoney(t.totalAmountScaled),
    SourceStore: t.sourceLocationName || '',
    DestStore: t.destLocationName || '',
    Vessel: t.vesselName || '',
    Ghat: t.ghatName || '',
    Supplier: t.supplierName || '',
    Recipient: t.recipientName || '',
    Status: t.status,
    CreatedBy: t.createdByName || t.createdBy,
    Remarks: t.notes || '',
  }));
}

export function parseUploadedExcel(file: File): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
        resolve(rows);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsArrayBuffer(file);
  });
}

export function buildWhatsAppSummary(params: {
  title: string;
  companyName?: string;
  dateRange: string;
  highlights: string[];
}): string {
  return [
    `*${params.companyName || 'SAN MARINE & SEAQUANT MARINE'}*`,
    `*SMSI INVENTORY PRO*`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 *${params.title}*`,
    `📅 সময়কাল: ${params.dateRange}`,
    ``,
    ...params.highlights.map((h) => `• ${h}`),
    ``,
    `🕒 তৈরি: ${getDhakaNow().display}`,
  ].join('\n');
}
