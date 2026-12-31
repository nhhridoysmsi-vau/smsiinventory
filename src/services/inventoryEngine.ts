import {
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  collection,
  getDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  APP_VERSION,
  CompanyId,
  InventoryItem,
  InventoryTransaction,
  MasterRecord,
  MasterType,
  MeasurementUnit,
  StockBalance,
  StockVerification,
  TxStatus,
  TxType,
  UserProfile,
} from '../types/erp';
import {
  buildBalanceId,
  DEFAULT_SYSTEM_UNITS,
  getCompanyMeta,
  getConversionFactor,
  getDhakaNow,
  makeSafeId,
  makeTxNumber,
  normalizeCompanyId,
  scaleMoney,
  scaleQty,
  unscaleQty,
} from '../utils/units';

export interface AuditInput {
  user: UserProfile;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  prevValue?: string;
  newValue?: string;
  reason?: string;
}

export async function logAudit(input: AuditInput): Promise<void> {
  const logId = makeSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      userId: input.user.uid,
      userName: input.user.fullName,
      userRole: input.user.role,
      action: input.action.slice(0, 80),
      entityType: input.entityType.slice(0, 64),
      ...(input.entityId ? { entityId: input.entityId.slice(0, 128) } : {}),
      summary: input.summary.slice(0, 500),
      ...(input.prevValue ? { prevValue: input.prevValue.slice(0, 1000) } : {}),
      ...(input.newValue ? { newValue: input.newValue.slice(0, 1000) } : {}),
      ...(input.reason ? { reason: input.reason.slice(0, 400) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write warning:', err);
  }
}

export async function createInAppNotification(payload: {
  type: string;
  title: string;
  titleEn?: string;
  message: string;
  messageEn?: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  targetRole?: string;
  entityType?: string;
  entityId?: string;
  createdBy?: string;
}): Promise<void> {
  const notifId = makeSafeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      type: payload.type.slice(0, 48),
      title: payload.title.slice(0, 160),
      ...(payload.titleEn ? { titleEn: payload.titleEn.slice(0, 160) } : {}),
      message: payload.message.slice(0, 500),
      ...(payload.messageEn ? { messageEn: payload.messageEn.slice(0, 500) } : {}),
      severity: payload.severity,
      ...(payload.targetRole ? { targetRole: payload.targetRole } : {}),
      ...(payload.entityType ? { entityType: payload.entityType } : {}),
      ...(payload.entityId ? { entityId: payload.entityId } : {}),
      isRead: false,
      readBy: [],
      ...(payload.createdBy ? { createdBy: payload.createdBy } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification write warning:', err);
  }
}

function emptyBalanceBase(
  item: InventoryItem,
  locationId: string,
  locationName: string,
  companyId: CompanyId = 'smsi'
) {
  const co = getCompanyMeta(companyId);
  return {
    companyId: co.id,
    companyName: co.name,
    itemId: item.id,
    itemCode: item.sku,
    itemName: item.name,
    unit: item.baseUnitCode,
    locationId,
    locationName,
    openingScaled: 0,
    purchasedScaled: 0,
    issuedScaled: 0,
    returnedGoodScaled: 0,
    returnedDamagedScaled: 0,
    transferInScaled: 0,
    transferOutScaled: 0,
    damagedScaled: 0,
    lostScaled: 0,
    consumedScaled: 0,
    adjustmentScaled: 0,
    usableScaled: 0,
    damagedBucketScaled: 0,
    outstandingReturnableScaled: 0,
    version: 1,
    updatedAt: serverTimestamp(),
  };
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export interface PurchaseLineInput {
  item: InventoryItem;
  qty: number;
  enteredUnit: string;
  unitPrice: number;
}

export async function postPurchaseBatch(params: {
  user: UserProfile;
  txGroupId: string; // idempotency base ID
  companyId?: CompanyId;
  date: string;
  time: string;
  invoiceNo?: string;
  supplierId?: string;
  supplierName: string;
  locationId: string;
  locationName: string;
  paymentStatus: 'paid' | 'partial' | 'due';
  paymentMethod: string;
  attachmentUrl?: string;
  notes?: string;
  lines: PurchaseLineInput[];
}): Promise<string[]> {
  const createdIds: string[] = [];
  const baseTxNo = makeTxNumber('PUR');
  const co = getCompanyMeta(params.companyId);

  for (let i = 0; i < params.lines.length; i++) {
    const line = params.lines[i];
    if (line.qty <= 0) continue;
    const txId = `${params.txGroupId}_L${i}`.slice(0, 120);
    const factor = getConversionFactor(line.enteredUnit, line.item.baseUnitCode, line.item.alternateUnits);
    const baseQtyScaled = scaleQty(line.qty * factor);
    const enteredQtyScaled = scaleQty(line.qty);
    const unitPriceScaled = scaleMoney(line.unitPrice);
    const totalAmountScaled = scaleMoney(line.qty * line.unitPrice);
    const balId = buildBalanceId(line.item.id, params.locationId, co.id);

    try {
      await runTransaction(db, async (tx) => {
        const txRef = doc(db, 'transactions', txId);
        const balRef = doc(db, 'stockBalances', balId);
        const itemRef = doc(db, 'items', line.item.id);

        const existingTx = await tx.get(txRef);
        if (existingTx.exists()) {
          throw new Error(`DUPLICATE_TX:${txId}`);
        }
        const balSnap = await tx.get(balRef);

        const txDoc = {
          txNumber: params.lines.length > 1 ? `${baseTxNo}-${i + 1}` : baseTxNo,
          companyId: co.id,
          companyName: co.name,
          type: TxType.PURCHASE,
          date: params.date,
          time: params.time,
          ...(params.invoiceNo ? { invoiceNo: params.invoiceNo.slice(0, 80) } : {}),
          itemId: line.item.id,
          itemCode: line.item.sku,
          itemName: line.item.name,
          categoryName: line.item.categoryName || '',
          unit: line.item.baseUnitCode,
          enteredUnit: line.enteredUnit,
          enteredQtyScaled,
          qtyScaled: baseQtyScaled,
          conversionFactor: factor,
          unitPriceScaled,
          totalAmountScaled,
          destLocationId: params.locationId,
          destLocationName: params.locationName,
          ...(params.supplierId ? { supplierId: params.supplierId } : {}),
          supplierName: params.supplierName.slice(0, 140),
          paymentStatus: params.paymentStatus,
          paymentMethod: params.paymentMethod.slice(0, 40),
          ...(params.attachmentUrl ? { attachmentUrl: params.attachmentUrl.slice(0, 500) } : {}),
          ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
          status: TxStatus.POSTED,
          createdBy: params.user.uid,
          createdByName: params.user.fullName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        tx.set(txRef, txDoc);

        if (!balSnap.exists()) {
          tx.set(balRef, {
            ...emptyBalanceBase(line.item, params.locationId, params.locationName, co.id),
            purchasedScaled: baseQtyScaled,
            usableScaled: baseQtyScaled,
          });
        } else {
          const cur = balSnap.data() as StockBalance;
          tx.update(balRef, {
            ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            itemName: line.item.name,
            locationName: params.locationName,
            purchasedScaled: num(cur.purchasedScaled) + baseQtyScaled,
            usableScaled: num(cur.usableScaled) + baseQtyScaled,
            version: num(cur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }

        if (!line.item.hasTransactions) {
          tx.update(itemRef, { hasTransactions: true, updatedAt: serverTimestamp() });
        }
      });
      createdIds.push(txId);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('DUPLICATE_TX:')) throw err;
      handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
    }
  }

  await logAudit({
    user: params.user,
    action: 'PURCHASE_POSTED',
    entityType: 'transaction',
    entityId: createdIds[0],
    summary: `[${co.shortName}] ক্রয় এন্ট্রি সম্পন্ন: ${params.supplierName} (${params.lines.length} আইটেম, ইনভয়েস: ${params.invoiceNo || '—'})`,
  });

  return createdIds;
}

export async function postOpeningStock(params: {
  user: UserProfile;
  txId: string;
  companyId?: CompanyId;
  date: string;
  time: string;
  item: InventoryItem;
  qty: number;
  enteredUnit: string;
  locationId: string;
  locationName: string;
  openingValue?: number;
  notes?: string;
}): Promise<string> {
  const co = getCompanyMeta(params.companyId);
  const factor = getConversionFactor(params.enteredUnit, params.item.baseUnitCode, params.item.alternateUnits);
  const baseQtyScaled = scaleQty(params.qty * factor);
  const balId = buildBalanceId(params.item.id, params.locationId, co.id);

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', params.txId);
      const balRef = doc(db, 'stockBalances', balId);
      const itemRef = doc(db, 'items', params.item.id);
      const existingTx = await tx.get(txRef);
      if (existingTx.exists()) throw new Error(`DUPLICATE_TX:${params.txId}`);
      const balSnap = await tx.get(balRef);

      tx.set(txRef, {
        txNumber: makeTxNumber('OPN'),
        companyId: co.id,
        companyName: co.name,
        type: TxType.OPENING,
        date: params.date,
        time: params.time,
        itemId: params.item.id,
        itemCode: params.item.sku,
        itemName: params.item.name,
        categoryName: params.item.categoryName || '',
        unit: params.item.baseUnitCode,
        enteredUnit: params.enteredUnit,
        enteredQtyScaled: scaleQty(params.qty),
        qtyScaled: baseQtyScaled,
        conversionFactor: factor,
        totalAmountScaled: scaleMoney(params.openingValue || 0),
        destLocationId: params.locationId,
        destLocationName: params.locationName,
        ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
        status: TxStatus.POSTED,
        createdBy: params.user.uid,
        createdByName: params.user.fullName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!balSnap.exists()) {
        tx.set(balRef, {
          ...emptyBalanceBase(params.item, params.locationId, params.locationName, co.id),
          openingScaled: baseQtyScaled,
          usableScaled: baseQtyScaled,
        });
      } else {
        const cur = balSnap.data() as StockBalance;
        tx.update(balRef, {
          ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
          openingScaled: num(cur.openingScaled) + baseQtyScaled,
          usableScaled: num(cur.usableScaled) + baseQtyScaled,
          version: num(cur.version) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      if (!params.item.hasTransactions) {
        tx.update(itemRef, { hasTransactions: true, updatedAt: serverTimestamp() });
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DUPLICATE_TX:')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `transactions/${params.txId}`);
  }

  await logAudit({
    user: params.user,
    action: 'OPENING_STOCK_POSTED',
    entityType: 'transaction',
    entityId: params.txId,
    summary: `[${co.shortName}] ওপেনিং স্টক যুক্ত: ${params.item.name} (${params.qty} ${params.enteredUnit}) @ ${params.locationName}`,
  });

  return params.txId;
}

export interface IssueLineInput {
  item: InventoryItem;
  qty: number;
  enteredUnit: string;
}

export async function postIssueBatch(params: {
  user: UserProfile;
  txGroupId: string;
  companyId?: CompanyId;
  date: string;
  time: string;
  challanNo: string;
  locationId: string;
  locationName: string;
  recipientName: string;
  vesselId?: string;
  vesselName?: string;
  ghatId?: string;
  ghatName?: string;
  departmentName?: string;
  purpose?: string;
  expectedReturnDate?: string;
  receiverAck?: string;
  notes?: string;
  lines: IssueLineInput[];
}): Promise<string[]> {
  const createdIds: string[] = [];
  const co = getCompanyMeta(params.companyId);

  // Single Firestore transaction across all lines guarantees zero partial issues and zero race-condition over-issue!
  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads first
      const reads: Array<{
        line: IssueLineInput;
        txId: string;
        factor: number;
        baseQtyScaled: number;
        balId: string;
        existingBal: StockBalance | null;
      }> = [];

      for (let i = 0; i < params.lines.length; i++) {
        const line = params.lines[i];
        if (line.qty <= 0) continue;
        const txId = `${params.txGroupId}_L${i}`.slice(0, 120);
        const factor = getConversionFactor(line.enteredUnit, line.item.baseUnitCode, line.item.alternateUnits);
        const baseQtyScaled = scaleQty(line.qty * factor);
        const balId = buildBalanceId(line.item.id, params.locationId, co.id);

        const existingTx = await tx.get(doc(db, 'transactions', txId));
        if (existingTx.exists()) {
          throw new Error(`DUPLICATE_TX:${txId}`);
        }
        const balSnap = await tx.get(doc(db, 'stockBalances', balId));
        const existingBal = balSnap.exists() ? (balSnap.data() as StockBalance) : null;
        const avail = existingBal ? num(existingBal.usableScaled) : 0;

        if (avail < baseQtyScaled) {
          throw new Error(
            `INSUFFICIENT_STOCK: [${co.shortName}] ${line.item.name} — মজুদ ${unscaleQty(avail)} ${line.item.baseUnitCode}, প্রয়োজন ${unscaleQty(baseQtyScaled)} ${line.item.baseUnitCode}`
          );
        }

        reads.push({ line, txId, factor, baseQtyScaled, balId, existingBal });
      }

      // Phase 2: ALL writes after validation passes
      for (let i = 0; i < reads.length; i++) {
        const r = reads[i];
        const cur = r.existingBal!;
        const txDoc = {
          txNumber: reads.length > 1 ? `${params.challanNo}-${i + 1}` : params.challanNo,
          companyId: co.id,
          companyName: co.name,
          type: TxType.ISSUE,
          date: params.date,
          time: params.time,
          challanNo: params.challanNo.slice(0, 80),
          itemId: r.line.item.id,
          itemCode: r.line.item.sku,
          itemName: r.line.item.name,
          categoryName: r.line.item.categoryName || '',
          unit: r.line.item.baseUnitCode,
          enteredUnit: r.line.enteredUnit,
          enteredQtyScaled: scaleQty(r.line.qty),
          qtyScaled: r.baseQtyScaled,
          conversionFactor: r.factor,
          sourceLocationId: params.locationId,
          sourceLocationName: params.locationName,
          recipientName: params.recipientName.slice(0, 140),
          ...(params.vesselId ? { vesselId: params.vesselId } : {}),
          ...(params.vesselName ? { vesselName: params.vesselName.slice(0, 140) } : {}),
          ...(params.ghatId ? { ghatId: params.ghatId } : {}),
          ...(params.ghatName ? { ghatName: params.ghatName.slice(0, 140) } : {}),
          ...(params.departmentName ? { departmentName: params.departmentName.slice(0, 140) } : {}),
          ...(params.purpose ? { purpose: params.purpose.slice(0, 300) } : {}),
          ...(params.expectedReturnDate ? { expectedReturnDate: params.expectedReturnDate } : {}),
          ...(params.receiverAck ? { receiverAck: params.receiverAck.slice(0, 160) } : {}),
          ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
          isReturnable: r.line.item.isReturnable,
          returnedQtyScaled: 0,
          status: TxStatus.POSTED,
          createdBy: params.user.uid,
          createdByName: params.user.fullName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        tx.set(doc(db, 'transactions', r.txId), txDoc);
        tx.update(doc(db, 'stockBalances', r.balId), {
          ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
          issuedScaled: num(cur.issuedScaled) + r.baseQtyScaled,
          usableScaled: num(cur.usableScaled) - r.baseQtyScaled,
          outstandingReturnableScaled: r.line.item.isReturnable
            ? num(cur.outstandingReturnableScaled) + r.baseQtyScaled
            : num(cur.outstandingReturnableScaled),
          version: num(cur.version) + 1,
          updatedAt: serverTimestamp(),
        });

        if (!r.line.item.hasTransactions) {
          tx.update(doc(db, 'items', r.line.item.id), {
            hasTransactions: true,
            updatedAt: serverTimestamp(),
          });
        }
        createdIds.push(r.txId);
      }
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('INSUFFICIENT_STOCK:') || err.message.startsWith('DUPLICATE_TX:'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'transactions/issue');
  }

  // Trigger low stock alert asynchronously if needed
  await logAudit({
    user: params.user,
    action: 'ISSUE_POSTED',
    entityType: 'transaction',
    entityId: createdIds[0],
    summary: `[${co.shortName}] মালামাল ইস্যু চালান ${params.challanNo}: ${params.recipientName}${params.vesselName ? ` · ${params.vesselName}` : ''} (${params.lines.length} আইটেম)`,
  });

  return createdIds;
}

export async function postMaterialReturn(params: {
  user: UserProfile;
  txId: string;
  date: string;
  time: string;
  issueTx: InventoryTransaction;
  item: InventoryItem;
  qty: number;
  condition: 'good' | 'used' | 'damaged' | 'unusable';
  destLocationId: string;
  destLocationName: string;
  returnedBy: string;
  notes?: string;
}): Promise<string> {
  const qtyScaled = scaleQty(params.qty);
  const co = getCompanyMeta(params.issueTx.companyId);
  const destBalId = buildBalanceId(params.item.id, params.destLocationId, co.id);
  const origBalId = buildBalanceId(
    params.item.id,
    params.issueTx.sourceLocationId || params.destLocationId,
    co.id
  );

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', params.txId);
      const issueRef = doc(db, 'transactions', params.issueTx.id);
      const destBalRef = doc(db, 'stockBalances', destBalId);
      const origBalRef = doc(db, 'stockBalances', origBalId);

      const dup = await tx.get(txRef);
      if (dup.exists()) throw new Error(`DUPLICATE_TX:${params.txId}`);

      const issueSnap = await tx.get(issueRef);
      if (!issueSnap.exists()) throw new Error('মূল ইস্যু চালান পাওয়া যায়নি।');
      const liveIssue = issueSnap.data() as InventoryTransaction;
      const alreadyReturned = num(liveIssue.returnedQtyScaled);
      const outstanding = num(liveIssue.qtyScaled) - alreadyReturned;

      if (qtyScaled > outstanding) {
        throw new Error(
          `EXCEEDS_OUTSTANDING: বাকি রয়েছে ${unscaleQty(outstanding)} ${liveIssue.unit}, কিন্তু রিটার্ন দেওয়া হয়েছে ${params.qty} ${liveIssue.unit}`
        );
      }

      const destSnap = await tx.get(destBalRef);
      const origSnap = destBalId === origBalId ? destSnap : await tx.get(origBalRef);

      const isGood = params.condition === 'good' || params.condition === 'used';

      tx.set(txRef, {
        txNumber: makeTxNumber('RET'),
        companyId: co.id,
        companyName: co.name,
        type: TxType.RETURN,
        date: params.date,
        time: params.time,
        refTxId: params.issueTx.id,
        challanNo: params.issueTx.challanNo || params.issueTx.txNumber,
        itemId: params.item.id,
        itemCode: params.item.sku,
        itemName: params.item.name,
        categoryName: params.item.categoryName || '',
        unit: params.item.baseUnitCode,
        enteredUnit: params.item.baseUnitCode,
        enteredQtyScaled: qtyScaled,
        qtyScaled,
        conversionFactor: 1,
        destLocationId: params.destLocationId,
        destLocationName: params.destLocationName,
        recipientName: params.returnedBy.slice(0, 140),
        ...(params.issueTx.vesselName ? { vesselName: params.issueTx.vesselName } : {}),
        ...(params.issueTx.ghatName ? { ghatName: params.issueTx.ghatName } : {}),
        condition: params.condition,
        ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
        status: TxStatus.POSTED,
        createdBy: params.user.uid,
        createdByName: params.user.fullName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(issueRef, {
        returnedQtyScaled: alreadyReturned + qtyScaled,
        updatedAt: serverTimestamp(),
      });

      if (destBalId === origBalId) {
        const cur = destSnap.exists()
          ? (destSnap.data() as StockBalance)
          : null;
        if (!cur) {
          tx.set(destBalRef, {
            ...emptyBalanceBase(params.item, params.destLocationId, params.destLocationName, co.id),
            returnedGoodScaled: isGood ? qtyScaled : 0,
            returnedDamagedScaled: isGood ? 0 : qtyScaled,
            usableScaled: isGood ? qtyScaled : 0,
            damagedBucketScaled: isGood ? 0 : qtyScaled,
          });
        } else {
          tx.update(destBalRef, {
            ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            returnedGoodScaled: isGood ? num(cur.returnedGoodScaled) + qtyScaled : num(cur.returnedGoodScaled),
            returnedDamagedScaled: !isGood ? num(cur.returnedDamagedScaled) + qtyScaled : num(cur.returnedDamagedScaled),
            usableScaled: isGood ? num(cur.usableScaled) + qtyScaled : num(cur.usableScaled),
            damagedBucketScaled: !isGood ? num(cur.damagedBucketScaled) + qtyScaled : num(cur.damagedBucketScaled),
            outstandingReturnableScaled: liveIssue.isReturnable
              ? Math.max(0, num(cur.outstandingReturnableScaled) - qtyScaled)
              : num(cur.outstandingReturnableScaled),
            version: num(cur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        if (origSnap.exists() && liveIssue.isReturnable) {
          const origCur = origSnap.data() as StockBalance;
          tx.update(origBalRef, {
            ...(!origCur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            outstandingReturnableScaled: Math.max(0, num(origCur.outstandingReturnableScaled) - qtyScaled),
            version: num(origCur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }
        if (!destSnap.exists()) {
          tx.set(destBalRef, {
            ...emptyBalanceBase(params.item, params.destLocationId, params.destLocationName, co.id),
            returnedGoodScaled: isGood ? qtyScaled : 0,
            returnedDamagedScaled: isGood ? 0 : qtyScaled,
            usableScaled: isGood ? qtyScaled : 0,
            damagedBucketScaled: isGood ? 0 : qtyScaled,
          });
        } else {
          const dCur = destSnap.data() as StockBalance;
          tx.update(destBalRef, {
            ...(!dCur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            returnedGoodScaled: isGood ? num(dCur.returnedGoodScaled) + qtyScaled : num(dCur.returnedGoodScaled),
            returnedDamagedScaled: !isGood ? num(dCur.returnedDamagedScaled) + qtyScaled : num(dCur.returnedDamagedScaled),
            usableScaled: isGood ? num(dCur.usableScaled) + qtyScaled : num(dCur.usableScaled),
            damagedBucketScaled: !isGood ? num(dCur.damagedBucketScaled) + qtyScaled : num(dCur.damagedBucketScaled),
            version: num(dCur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('EXCEEDS_OUTSTANDING:') || err.message.startsWith('DUPLICATE_TX:'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${params.txId}`);
  }

  await logAudit({
    user: params.user,
    action: 'RETURN_POSTED',
    entityType: 'transaction',
    entityId: params.txId,
    summary: `[${co.shortName}] রিটার্ন এন্ট্রি: ${params.item.name} (${params.qty} ${params.item.baseUnitCode}, অবস্থা: ${params.condition}) — চালান: ${params.issueTx.challanNo || params.issueTx.txNumber}`,
  });

  return params.txId;
}

export async function postStockTransfer(params: {
  user: UserProfile;
  txId: string;
  companyId?: CompanyId;
  date: string;
  time: string;
  item: InventoryItem;
  qty: number;
  enteredUnit: string;
  sourceLocationId: string;
  sourceLocationName: string;
  destLocationId: string;
  destLocationName: string;
  receiverAck?: string;
  notes?: string;
}): Promise<string> {
  if (params.sourceLocationId === params.destLocationId) {
    throw new Error('SAME_LOCATION');
  }
  const co = getCompanyMeta(params.companyId);
  const factor = getConversionFactor(params.enteredUnit, params.item.baseUnitCode, params.item.alternateUnits);
  const baseQtyScaled = scaleQty(params.qty * factor);
  const srcBalId = buildBalanceId(params.item.id, params.sourceLocationId, co.id);
  const dstBalId = buildBalanceId(params.item.id, params.destLocationId, co.id);

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', params.txId);
      const srcRef = doc(db, 'stockBalances', srcBalId);
      const dstRef = doc(db, 'stockBalances', dstBalId);

      const dup = await tx.get(txRef);
      if (dup.exists()) throw new Error(`DUPLICATE_TX:${params.txId}`);

      const srcSnap = await tx.get(srcRef);
      const dstSnap = await tx.get(dstRef);

      const srcCur = srcSnap.exists() ? (srcSnap.data() as StockBalance) : null;
      const avail = srcCur ? num(srcCur.usableScaled) : 0;
      if (avail < baseQtyScaled) {
        throw new Error(
          `INSUFFICIENT_STOCK: [${co.shortName}] ${params.item.name} — উৎস গুদামে মজুদ ${unscaleQty(avail)} ${params.item.baseUnitCode}`
        );
      }

      tx.set(txRef, {
        txNumber: makeTxNumber('TRF'),
        companyId: co.id,
        companyName: co.name,
        type: TxType.TRANSFER,
        date: params.date,
        time: params.time,
        itemId: params.item.id,
        itemCode: params.item.sku,
        itemName: params.item.name,
        categoryName: params.item.categoryName || '',
        unit: params.item.baseUnitCode,
        enteredUnit: params.enteredUnit,
        enteredQtyScaled: scaleQty(params.qty),
        qtyScaled: baseQtyScaled,
        conversionFactor: factor,
        sourceLocationId: params.sourceLocationId,
        sourceLocationName: params.sourceLocationName,
        destLocationId: params.destLocationId,
        destLocationName: params.destLocationName,
        ...(params.receiverAck ? { receiverAck: params.receiverAck.slice(0, 160) } : {}),
        ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
        status: TxStatus.POSTED,
        createdBy: params.user.uid,
        createdByName: params.user.fullName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(srcRef, {
        ...(!srcCur!.companyId ? { companyId: co.id, companyName: co.name } : {}),
        transferOutScaled: num(srcCur!.transferOutScaled) + baseQtyScaled,
        usableScaled: num(srcCur!.usableScaled) - baseQtyScaled,
        version: num(srcCur!.version) + 1,
        updatedAt: serverTimestamp(),
      });

      if (!dstSnap.exists()) {
        tx.set(dstRef, {
          ...emptyBalanceBase(params.item, params.destLocationId, params.destLocationName, co.id),
          transferInScaled: baseQtyScaled,
          usableScaled: baseQtyScaled,
        });
      } else {
        const dstCur = dstSnap.data() as StockBalance;
        tx.update(dstRef, {
          ...(!dstCur.companyId ? { companyId: co.id, companyName: co.name } : {}),
          transferInScaled: num(dstCur.transferInScaled) + baseQtyScaled,
          usableScaled: num(dstCur.usableScaled) + baseQtyScaled,
          version: num(dstCur.version) + 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('INSUFFICIENT_STOCK:') || err.message.startsWith('DUPLICATE_TX:'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${params.txId}`);
  }

  await logAudit({
    user: params.user,
    action: 'TRANSFER_POSTED',
    entityType: 'transaction',
    entityId: params.txId,
    summary: `[${co.shortName}] ট্রান্সফার: ${params.item.name} (${params.qty} ${params.enteredUnit}) ${params.sourceLocationName} → ${params.destLocationName}`,
  });

  return params.txId;
}

export async function postLossOrDamage(params: {
  user: UserProfile;
  txId: string;
  companyId?: CompanyId;
  date: string;
  time: string;
  type: TxType.DAMAGE | TxType.LOST | TxType.UNUSABLE | TxType.CONSUMED | TxType.WRITE_OFF;
  item: InventoryItem;
  qty: number;
  locationId: string;
  locationName: string;
  recipientName?: string;
  purpose: string;
  attachmentUrl?: string;
  notes?: string;
}): Promise<string> {
  const co = getCompanyMeta(params.companyId);
  const qtyScaled = scaleQty(params.qty);
  const balId = buildBalanceId(params.item.id, params.locationId, co.id);

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', params.txId);
      const balRef = doc(db, 'stockBalances', balId);
      const dup = await tx.get(txRef);
      if (dup.exists()) throw new Error(`DUPLICATE_TX:${params.txId}`);

      const balSnap = await tx.get(balRef);
      const cur = balSnap.exists() ? (balSnap.data() as StockBalance) : null;
      const avail = cur ? num(cur.usableScaled) : 0;
      if (avail < qtyScaled) {
        throw new Error(
          `INSUFFICIENT_STOCK: [${co.shortName}] ${params.item.name} — মজুদ ${unscaleQty(avail)} ${params.item.baseUnitCode}`
        );
      }

      tx.set(txRef, {
        txNumber: makeTxNumber('DMG'),
        companyId: co.id,
        companyName: co.name,
        type: params.type,
        date: params.date,
        time: params.time,
        itemId: params.item.id,
        itemCode: params.item.sku,
        itemName: params.item.name,
        categoryName: params.item.categoryName || '',
        unit: params.item.baseUnitCode,
        enteredUnit: params.item.baseUnitCode,
        enteredQtyScaled: qtyScaled,
        qtyScaled,
        conversionFactor: 1,
        sourceLocationId: params.locationId,
        sourceLocationName: params.locationName,
        ...(params.recipientName ? { recipientName: params.recipientName.slice(0, 140) } : {}),
        purpose: params.purpose.slice(0, 300),
        ...(params.attachmentUrl ? { attachmentUrl: params.attachmentUrl.slice(0, 500) } : {}),
        ...(params.notes ? { notes: params.notes.slice(0, 600) } : {}),
        status: TxStatus.POSTED,
        createdBy: params.user.uid,
        createdByName: params.user.fullName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const isDamageBucket = params.type === TxType.DAMAGE || params.type === TxType.UNUSABLE;
      const isLost = params.type === TxType.LOST || params.type === TxType.WRITE_OFF;

      tx.update(balRef, {
        ...(!cur!.companyId ? { companyId: co.id, companyName: co.name } : {}),
        usableScaled: avail - qtyScaled,
        damagedScaled: isDamageBucket ? num(cur!.damagedScaled) + qtyScaled : num(cur!.damagedScaled),
        damagedBucketScaled: isDamageBucket ? num(cur!.damagedBucketScaled) + qtyScaled : num(cur!.damagedBucketScaled),
        lostScaled: isLost ? num(cur!.lostScaled) + qtyScaled : num(cur!.lostScaled),
        consumedScaled: params.type === TxType.CONSUMED ? num(cur!.consumedScaled) + qtyScaled : num(cur!.consumedScaled),
        version: num(cur!.version) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('INSUFFICIENT_STOCK:') || err.message.startsWith('DUPLICATE_TX:'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${params.txId}`);
  }

  await logAudit({
    user: params.user,
    action: `STOCK_${params.type.toUpperCase()}`,
    entityType: 'transaction',
    entityId: params.txId,
    summary: `[${co.shortName}] ক্ষতি/ব্যবহার রেকর্ড (${params.type}): ${params.item.name} (${params.qty} ${params.item.baseUnitCode}) — কারণ: ${params.purpose}`,
  });

  return params.txId;
}

export async function approveVerificationAdjustment(params: {
  user: UserProfile;
  verification: StockVerification;
  approve: boolean;
}): Promise<void> {
  const verRef = doc(db, 'verifications', params.verification.id);
  if (!params.approve) {
    await updateDoc(verRef, {
      status: 'rejected',
      approvedBy: params.user.uid,
      approvedByName: params.user.fullName,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      user: params.user,
      action: 'VERIFICATION_REJECTED',
      entityType: 'verification',
      entityId: params.verification.id,
      summary: `ফিজিক্যাল ভেরিফিকেশন প্রত্যাখ্যান: ${params.verification.itemName}`,
    });
    return;
  }

  const adjTxId = makeSafeId('adj');
  const co = getCompanyMeta(params.verification.companyId);
  const balId = buildBalanceId(params.verification.itemId, params.verification.locationId, co.id);

  try {
    await runTransaction(db, async (tx) => {
      const vSnap = await tx.get(verRef);
      if (!vSnap.exists()) throw new Error('ভেরিফিকেশন রেকর্ড পাওয়া যায়নি।');
      const liveV = vSnap.data() as StockVerification;
      if (liveV.status !== 'pending') throw new Error('এই ভেরিফিকেশনটি আগেই প্রক্রিয়াকৃত হয়েছে।');

      const balRef = doc(db, 'stockBalances', balId);
      const balSnap = await tx.get(balRef);
      const cur = balSnap.exists() ? (balSnap.data() as StockBalance) : null;
      const curUsable = cur ? num(cur.usableScaled) : 0;
      const diff = liveV.physicalQtyScaled - curUsable;

      const { date, time } = getDhakaNow();
      if (diff !== 0) {
        tx.set(doc(db, 'transactions', adjTxId), {
          txNumber: makeTxNumber('ADJ'),
          companyId: co.id,
          companyName: co.name,
          type: TxType.ADJUSTMENT,
          date,
          time,
          refTxId: liveV.id,
          itemId: liveV.itemId,
          itemCode: liveV.itemCode || '',
          itemName: liveV.itemName,
          unit: liveV.unit,
          qtyScaled: diff,
          destLocationId: liveV.locationId,
          destLocationName: liveV.locationName,
          purpose: liveV.reason || 'ফিজিক্যাল ভেরিফিকেশন সমন্বয়',
          status: TxStatus.APPROVED,
          createdBy: params.user.uid,
          createdByName: params.user.fullName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (!balSnap.exists()) {
        tx.set(balRef, {
          companyId: co.id,
          companyName: co.name,
          itemId: liveV.itemId,
          itemCode: liveV.itemCode || '',
          itemName: liveV.itemName,
          unit: liveV.unit,
          locationId: liveV.locationId,
          locationName: liveV.locationName,
          adjustmentScaled: diff,
          usableScaled: liveV.physicalQtyScaled,
          damagedBucketScaled: 0,
          outstandingReturnableScaled: 0,
          version: 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(balRef, {
          ...(!cur!.companyId ? { companyId: co.id, companyName: co.name } : {}),
          adjustmentScaled: num(cur!.adjustmentScaled) + diff,
          usableScaled: liveV.physicalQtyScaled,
          version: num(cur!.version) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(verRef, {
        status: 'approved',
        approvedBy: params.user.uid,
        approvedByName: params.user.fullName,
        approvedAt: serverTimestamp(),
        adjustmentTxId: diff !== 0 ? adjTxId : '',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `verifications/${params.verification.id}`);
  }

  await logAudit({
    user: params.user,
    action: 'VERIFICATION_APPROVED',
    entityType: 'verification',
    entityId: params.verification.id,
    summary: `[${co.shortName}] ভেরিফিকেশন অনুমোদিত ও স্টক সমন্বয়: ${params.verification.itemName} (ফিজিক্যাল: ${unscaleQty(params.verification.physicalQtyScaled)} ${params.verification.unit})`,
  });
}

export async function seedInitialStarterData(user: UserProfile): Promise<{ created: number }> {
  const settingsRef = doc(db, 'appSettings', 'company');
  const existing = await getDoc(settingsRef);
  if (existing.exists() && existing.data()?.seededAt) {
    return { created: 0 };
  }

  const batch = writeBatch(db);
  let count = 0;

  // 1. Default system measurement units
  for (const u of DEFAULT_SYSTEM_UNITS) {
    const unitRef = doc(db, 'units', u.code);
    batch.set(
      unitRef,
      {
        code: u.code,
        name: u.name,
        nameBn: u.nameBn,
        symbol: u.symbol,
        allowDecimals: u.allowDecimals,
        isActive: true,
        isSystem: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    count++;
  }

  // 2. Starter locations / categories
  const starters: Array<{ id: string; type: MasterType; name: string; nameBn: string; code: string }> = [
    { id: 'wh_main', type: MasterType.WAREHOUSE, code: 'WH-01', name: 'Main Central Store', nameBn: 'প্রধান কেন্দ্রীয় গুদাম' },
    { id: 'wh_ctg', type: MasterType.WAREHOUSE, code: 'WH-02', name: 'Chattogram Port Store', nameBn: 'চট্টগ্রাম বন্দর স্টোর' },
    { id: 'cat_seal', type: MasterType.CATEGORY, code: 'CAT-SEAL', name: 'Sealing & Security', nameBn: 'সিলিং ও নিরাপত্তা সামগ্রী' },
    { id: 'cat_marine', type: MasterType.CATEGORY, code: 'CAT-MAR', name: 'Marine Survey Gear', nameBn: 'মেরিন সার্ভে সরঞ্জাম' },
    { id: 'cat_lube', type: MasterType.CATEGORY, code: 'CAT-LUB', name: 'Oil & Lubricants', nameBn: 'লুব্রিকেন্ট ও অয়েল' },
    { id: 'cat_office', type: MasterType.CATEGORY, code: 'CAT-OFF', name: 'Stationery & Office', nameBn: 'স্টেশনারি ও অফিস সামগ্রী' },
    { id: 'dept_survey', type: MasterType.DEPARTMENT, code: 'DEP-SRV', name: 'Survey Operations', nameBn: 'সার্ভে অপারেশন বিভাগ' },
  ];

  for (const s of starters) {
    batch.set(
      doc(db, 'masterData', s.id),
      {
        type: s.type,
        code: s.code,
        name: s.name,
        nameBn: s.nameBn,
        isActive: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    count++;
  }

  // 3. Company settings
  batch.set(
    settingsRef,
    {
      companyName: 'SAN MARINE SURVEY & INSPECTION',
      tagline: 'Smart Inventory. Secure Records. Complete Control.',
      currency: 'BDT (৳)',
      timezone: 'Asia/Dhaka',
      defaultLanguage: 'bn',
      appVersion: APP_VERSION,
      lowStockAlertEnabled: true,
      seededAt: serverTimestamp(),
      seededBy: user.uid,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  await batch.commit();

  await logAudit({
    user,
    action: 'INITIAL_UNITS_INITIALIZED',
    entityType: 'system',
    summary: `প্রাথমিক পরিমাপ ইউনিট ও প্রধান গুদাম সেটআপ সম্পন্ন (${count} রেকর্ড)।`,
  });

  return { created: count };
}

export async function reversePostedTransaction(params: {
  user: UserProfile;
  txRecord: InventoryTransaction;
  reason: string;
}): Promise<string> {
  const revId = makeSafeId('rev');
  const t = params.txRecord;
  const locId =
    t.type === TxType.PURCHASE || t.type === TxType.OPENING || t.type === TxType.RETURN
      ? t.destLocationId
      : t.sourceLocationId;

  if (!locId) throw new Error('লেনদেনের গুদাম লোকেশন পাওয়া যায়নি।');
  const co = getCompanyMeta(t.companyId);
  const balId = buildBalanceId(t.itemId, locId, co.id);

  try {
    await runTransaction(db, async (tx) => {
      const origRef = doc(db, 'transactions', t.id);
      const balRef = doc(db, 'stockBalances', balId);

      const origSnap = await tx.get(origRef);
      if (!origSnap.exists()) throw new Error('মূল লেনদেনটি পাওয়া যায়নি।');
      const live = origSnap.data() as InventoryTransaction;
      if (live.status === TxStatus.REVERSED) throw new Error('এই লেনদেনটি আগেই রিভার্স করা হয়েছে।');

      const balSnap = await tx.get(balRef);
      const cur = balSnap.exists() ? (balSnap.data() as StockBalance) : null;
      if (!cur) throw new Error('সংশ্লিষ্ট স্টক ব্যালেন্স পাওয়া যায়নি।');

      let delta = 0;
      if (t.type === TxType.PURCHASE || t.type === TxType.OPENING) {
        delta = -t.qtyScaled;
      } else if (t.type === TxType.ISSUE || t.type === TxType.DAMAGE || t.type === TxType.LOST || t.type === TxType.UNUSABLE || t.type === TxType.CONSUMED || t.type === TxType.WRITE_OFF) {
        delta = t.qtyScaled;
      } else if (t.type === TxType.RETURN) {
        delta = t.condition === 'damaged' || t.condition === 'unusable' ? 0 : -t.qtyScaled;
      } else {
        throw new Error('ট্রান্সফার বা অ্যাডজাস্টমেন্ট সরাসরি রিভার্স করা যাবে না; নতুন বিপরীত এন্ট্রি করুন।');
      }

      const nextUsable = num(cur.usableScaled) + delta;
      if (nextUsable < 0) {
        throw new Error('INSUFFICIENT_STOCK: রিভার্স করলে স্টক নেগেটিভ হয়ে যাবে!');
      }

      const { date, time } = getDhakaNow();
      tx.set(doc(db, 'transactions', revId), {
        txNumber: makeTxNumber('REV'),
        companyId: normalizeCompanyId(t.companyId),
        companyName: co.name,
        type: TxType.REVERSAL,
        date,
        time,
        refTxId: t.id,
        itemId: t.itemId,
        itemCode: t.itemCode || '',
        itemName: t.itemName,
        unit: t.unit,
        qtyScaled: delta,
        destLocationId: locId,
        destLocationName: t.destLocationName || t.sourceLocationName || '',
        purpose: `রিভার্সাল (${t.txNumber}): ${params.reason}`.slice(0, 300),
        status: TxStatus.POSTED,
        createdBy: params.user.uid,
        createdByName: params.user.fullName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(origRef, {
        status: TxStatus.REVERSED,
        reversedByTxId: revId,
        notes: `${t.notes ? t.notes + ' | ' : ''}রিভার্সড: ${params.reason}`.slice(0, 600),
        updatedAt: serverTimestamp(),
      });

      tx.update(balRef, {
        ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
        usableScaled: nextUsable,
        version: num(cur.version) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('INSUFFICIENT_STOCK:')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `transactions/${t.id}`);
  }

  await logAudit({
    user: params.user,
    action: 'TRANSACTION_REVERSED',
    entityType: 'transaction',
    entityId: t.id,
    reason: params.reason,
    summary: `[${co.shortName}] লেনদেন রিভার্স করা হয়েছে: ${t.txNumber} (${t.itemName})`,
  });

  return revId;
}

export interface EditTxDetailsInput {
  user: UserProfile;
  txRecord: InventoryTransaction;
  date?: string;
  invoiceNo?: string;
  challanNo?: string;
  supplierName?: string;
  recipientName?: string;
  vesselName?: string;
  ghatName?: string;
  departmentName?: string;
  purpose?: string;
  expectedReturnDate?: string;
  paymentStatus?: 'paid' | 'partial' | 'due';
  paymentMethod?: string;
  notes?: string;
}

export async function editTransactionDetails(params: EditTxDetailsInput): Promise<void> {
  const t = params.txRecord;
  const co = getCompanyMeta(t.companyId);
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.date !== undefined && params.date.trim()) patch.date = params.date.trim().slice(0, 20);
  if (params.invoiceNo !== undefined) patch.invoiceNo = params.invoiceNo.trim().slice(0, 80);
  if (params.challanNo !== undefined) patch.challanNo = params.challanNo.trim().slice(0, 80);
  if (params.supplierName !== undefined) patch.supplierName = params.supplierName.trim().slice(0, 140);
  if (params.recipientName !== undefined) patch.recipientName = params.recipientName.trim().slice(0, 140);
  if (params.vesselName !== undefined) patch.vesselName = params.vesselName.trim().slice(0, 140);
  if (params.ghatName !== undefined) patch.ghatName = params.ghatName.trim().slice(0, 140);
  if (params.departmentName !== undefined) patch.departmentName = params.departmentName.trim().slice(0, 140);
  if (params.purpose !== undefined) patch.purpose = params.purpose.trim().slice(0, 300);
  if (params.expectedReturnDate !== undefined) patch.expectedReturnDate = params.expectedReturnDate.trim().slice(0, 24);
  if (params.paymentStatus !== undefined) patch.paymentStatus = params.paymentStatus;
  if (params.paymentMethod !== undefined) patch.paymentMethod = params.paymentMethod.trim().slice(0, 40);
  if (params.notes !== undefined) patch.notes = params.notes.trim().slice(0, 600);

  try {
    await updateDoc(doc(db, 'transactions', t.id), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `transactions/${t.id}`);
  }

  await logAudit({
    user: params.user,
    action: 'TRANSACTION_EDITED',
    entityType: 'transaction',
    entityId: t.id,
    summary: `[${co.shortName}] লেনদেনের তথ্য সংশোধন: ${t.txNumber} (${t.itemName})`,
  });
}

export async function reassignTransactionCompany(params: {
  user: UserProfile;
  txRecord: InventoryTransaction;
  newCompanyId: CompanyId;
  reason?: string;
}): Promise<void> {
  const t = params.txRecord;
  const targetCo = getCompanyMeta(params.newCompanyId);

  if (normalizeCompanyId(t.companyId) === targetCo.id) {
    throw new Error('এই লেনদেনটি আগেই নির্বাচিত কোম্পানিতে আছে।');
  }
  if (t.status === TxStatus.REVERSED) {
    throw new Error('রিভার্স হওয়া লেনদেনের কোম্পানি বদলানো যাবে না।');
  }
  if (t.type === TxType.REVERSAL || t.type === TxType.ADJUSTMENT || t.type === TxType.TRANSFER) {
    throw new Error('ট্রান্সফার, অ্যাডজাস্টমেন্ট বা রিভার্সাল সরাসরি সরানো যাবে না; নতুন এন্ট্রি করুন।');
  }
  if (t.type === TxType.ISSUE && num(t.returnedQtyScaled) > 0) {
    throw new Error('এই ইস্যুর বিপরীতে আগেই আংশিক বা পূর্ণ রিটার্ন এন্ট্রি আছে — আগে রিটার্ন এন্ট্রিটি রিভার্স করুন।');
  }

  let resolvedOldCo = getCompanyMeta(t.companyId);
  let debugContext = `tx=${t.id} | role=${params.user.role}`;

  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'transactions', t.id);
      const liveTxSnap = await tx.get(txRef);
      if (!liveTxSnap.exists()) {
        throw new Error('CUSTOM_MOVE: লেনদেনটি পাওয়া যায়নি। পেজটি রিফ্রেশ করে দেখুন।');
      }
      const liveTx = liveTxSnap.data() as InventoryTransaction;

      const oldCo = getCompanyMeta(liveTx.companyId);
      resolvedOldCo = oldCo;
      if (oldCo.id === targetCo.id) {
        throw new Error('CUSTOM_MOVE: এই লেনদেনটি আগেই নির্বাচিত কোম্পানিতে আছে।');
      }
      if (liveTx.status === TxStatus.REVERSED) {
        throw new Error('CUSTOM_MOVE: লেনদেনটি আগেই রিভার্স হয়েছে।');
      }
      if (liveTx.type === TxType.REVERSAL || liveTx.type === TxType.ADJUSTMENT || liveTx.type === TxType.TRANSFER) {
        throw new Error('CUSTOM_MOVE: ট্রান্সফার, অ্যাডজাস্টমেন্ট বা রিভার্সাল সরাসরি সরানো যাবে না; নতুন এন্ট্রি করুন।');
      }
      if (liveTx.type === TxType.ISSUE && num(liveTx.returnedQtyScaled) > 0) {
        throw new Error('CUSTOM_MOVE: এই ইস্যুর বিপরীতে আগেই আংশিক বা পূর্ণ রিটার্ন এন্ট্রি আছে — আগে রিটার্ন এন্ট্রিটি রিভার্স বা ডিলিট করুন।');
      }

      const locId =
        liveTx.type === TxType.PURCHASE || liveTx.type === TxType.OPENING || liveTx.type === TxType.RETURN
          ? liveTx.destLocationId
          : liveTx.sourceLocationId;
      const locName =
        liveTx.type === TxType.PURCHASE || liveTx.type === TxType.OPENING || liveTx.type === TxType.RETURN
          ? liveTx.destLocationName || locId || ''
          : liveTx.sourceLocationName || locId || '';

      if (!locId) {
        throw new Error('CUSTOM_MOVE: লেনদেনের গুদাম লোকেশন পাওয়া যায়নি।');
      }

      const oldBalId = buildBalanceId(liveTx.itemId, locId, oldCo.id);
      const newBalId = buildBalanceId(liveTx.itemId, locId, targetCo.id);
      const qty = num(liveTx.qtyScaled);
      const oldBalRef = doc(db, 'stockBalances', oldBalId);
      const newBalRef = doc(db, 'stockBalances', newBalId);

      const oldBalSnap = await tx.get(oldBalRef);
      const newBalSnap = await tx.get(newBalRef);
      if (!oldBalSnap.exists()) {
        throw new Error('CUSTOM_MOVE: পুরোনো কোম্পানির স্টক ব্যালেন্স পাওয়া যায়নি।');
      }
      const oldCur = oldBalSnap.data() as StockBalance;
      const newExists = newBalSnap.exists();
      const newCur = newExists ? (newBalSnap.data() as StockBalance) : null;

      debugContext = `tx=${t.id} | oldBal=${oldBalId}(v${num(oldCur.version)},co=${String(oldCur.companyId ?? 'none')}) | newBal=${newBalId}(exists=${newExists}) | role=${params.user.role}`;

      const stubItem: InventoryItem = {
        id: liveTx.itemId,
        sku: (liveTx.itemCode || oldCur.itemCode || liveTx.itemId).slice(0, 64),
        name: (liveTx.itemName || oldCur.itemName || 'Item').slice(0, 160),
        baseUnitCode: liveTx.unit.slice(0, 24),
        isReturnable: Boolean(liveTx.isReturnable),
        isActive: true,
        createdBy: params.user.uid,
      };
      const baseNew = newCur
        ? { ...newCur }
        : (emptyBalanceBase(stubItem, locId, locName.slice(0, 140), targetCo.id) as StockBalance);

      const hasValidOldCo = oldCur.companyId === 'smsi' || oldCur.companyId === 'seaquant';
      const oldUpdate: Record<string, unknown> = {
        ...(!hasValidOldCo ? { companyId: oldCo.id, companyName: oldCo.name } : {}),
        version: Math.max(1, num(oldCur.version)) + 1,
        updatedAt: serverTimestamp(),
      };

      const hasValidNewCo = newCur?.companyId === 'smsi' || newCur?.companyId === 'seaquant';
      const newPatch: Record<string, unknown> = !newExists
        ? {
            ...emptyBalanceBase(stubItem, locId, locName.slice(0, 140), targetCo.id),
            version: 1,
            updatedAt: serverTimestamp(),
          }
        : {
            ...(!hasValidNewCo ? { companyId: targetCo.id, companyName: targetCo.name } : {}),
            version: Math.max(1, num(baseNew.version)) + 1,
            updatedAt: serverTimestamp(),
          };

      if (liveTx.type === TxType.PURCHASE || liveTx.type === TxType.OPENING) {
        const nextOldUsable = num(oldCur.usableScaled) - qty;
        if (nextOldUsable < 0) {
          throw new Error(
            `INSUFFICIENT_MOVE: ${oldCo.shortNameBn} থেকে এই ক্রয় সরালে স্টক নেগেটিভ হয়ে যাবে। আগে এই আইটেমের ইস্যু/খরচ এন্ট্রিগুলো সরান বা রিভার্স করুন।`
          );
        }
        oldUpdate.usableScaled = nextOldUsable;
        newPatch.usableScaled = Math.max(0, num(baseNew.usableScaled) + qty);
        if (liveTx.type === TxType.PURCHASE) {
          oldUpdate.purchasedScaled = Math.max(0, num(oldCur.purchasedScaled) - qty);
          newPatch.purchasedScaled = Math.max(0, num(baseNew.purchasedScaled) + qty);
        } else {
          oldUpdate.openingScaled = Math.max(0, num(oldCur.openingScaled) - qty);
          newPatch.openingScaled = Math.max(0, num(baseNew.openingScaled) + qty);
        }
      } else if (liveTx.type === TxType.ISSUE) {
        const nextNewUsable = num(baseNew.usableScaled) - qty;
        if (nextNewUsable < 0) {
          throw new Error(
            `INSUFFICIENT_MOVE: ${targetCo.shortNameBn}-এ এই আইটেমের পর্যাপ্ত স্টক নেই। আগে সংশ্লিষ্ট ক্রয়/ওপেনিং এন্ট্রিটি ${targetCo.shortNameBn}-এ নিন।`
          );
        }
        oldUpdate.usableScaled = Math.max(0, num(oldCur.usableScaled) + qty);
        oldUpdate.issuedScaled = Math.max(0, num(oldCur.issuedScaled) - qty);
        newPatch.usableScaled = nextNewUsable;
        newPatch.issuedScaled = Math.max(0, num(baseNew.issuedScaled) + qty);
        if (liveTx.isReturnable) {
          oldUpdate.outstandingReturnableScaled = Math.max(0, num(oldCur.outstandingReturnableScaled) - qty);
          newPatch.outstandingReturnableScaled = Math.max(0, num(baseNew.outstandingReturnableScaled) + qty);
        }
      } else if (liveTx.type === TxType.RETURN) {
        const isDmg = liveTx.condition === 'damaged' || liveTx.condition === 'unusable';
        if (isDmg) {
          const nextOldDmg = num(oldCur.damagedBucketScaled) - qty;
          if (nextOldDmg < 0) {
            throw new Error('INSUFFICIENT_MOVE: ক্ষতিগ্রস্ত ব্যালেন্স যথেষ্ট নেই।');
          }
          oldUpdate.damagedBucketScaled = nextOldDmg;
          oldUpdate.returnedDamagedScaled = Math.max(0, num(oldCur.returnedDamagedScaled) - qty);
          newPatch.damagedBucketScaled = Math.max(0, num(baseNew.damagedBucketScaled) + qty);
          newPatch.returnedDamagedScaled = Math.max(0, num(baseNew.returnedDamagedScaled) + qty);
        } else {
          const nextOldUsable = num(oldCur.usableScaled) - qty;
          if (nextOldUsable < 0) {
            throw new Error('INSUFFICIENT_MOVE: ভালো রিটার্ন সরালে স্টক নেগেটিভ হবে।');
          }
          oldUpdate.usableScaled = nextOldUsable;
          oldUpdate.returnedGoodScaled = Math.max(0, num(oldCur.returnedGoodScaled) - qty);
          newPatch.usableScaled = Math.max(0, num(baseNew.usableScaled) + qty);
          newPatch.returnedGoodScaled = Math.max(0, num(baseNew.returnedGoodScaled) + qty);
        }
      } else {
        // DAMAGE, LOST, UNUSABLE, CONSUMED, WRITE_OFF
        const nextNewUsable = num(baseNew.usableScaled) - qty;
        if (nextNewUsable < 0) {
          throw new Error(
            `INSUFFICIENT_MOVE: ${targetCo.shortNameBn}-এ পর্যাপ্ত স্টক নেই। আগে ক্রয়/ওপেনিং এন্ট্রিটি সরান।`
          );
        }
        oldUpdate.usableScaled = Math.max(0, num(oldCur.usableScaled) + qty);
        newPatch.usableScaled = nextNewUsable;
        if (liveTx.type === TxType.DAMAGE || liveTx.type === TxType.UNUSABLE) {
          oldUpdate.damagedScaled = Math.max(0, num(oldCur.damagedScaled) - qty);
          oldUpdate.damagedBucketScaled = Math.max(0, num(oldCur.damagedBucketScaled) - qty);
          newPatch.damagedScaled = Math.max(0, num(baseNew.damagedScaled) + qty);
          newPatch.damagedBucketScaled = Math.max(0, num(baseNew.damagedBucketScaled) + qty);
        } else if (liveTx.type === TxType.LOST || liveTx.type === TxType.WRITE_OFF) {
          oldUpdate.lostScaled = Math.max(0, num(oldCur.lostScaled) - qty);
          newPatch.lostScaled = Math.max(0, num(baseNew.lostScaled) + qty);
        } else {
          oldUpdate.consumedScaled = Math.max(0, num(oldCur.consumedScaled) - qty);
          newPatch.consumedScaled = Math.max(0, num(baseNew.consumedScaled) + qty);
        }
      }

      tx.update(oldBalRef, oldUpdate);
      if (newExists) {
        tx.update(newBalRef, newPatch);
      } else {
        tx.set(newBalRef, newPatch);
      }

      const txUpdate: Record<string, unknown> = {
        companyId: targetCo.id,
        companyName: targetCo.name,
        updatedAt: serverTimestamp(),
      };
      if (params.reason?.trim()) {
        txUpdate.notes = `${liveTx.notes ? liveTx.notes + ' | ' : ''}কোম্পানি পরিবর্তন (${oldCo.code}→${targetCo.code}): ${params.reason.trim()}`.slice(0, 600);
      }

      tx.update(txRef, txUpdate);
    });
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('INSUFFICIENT_MOVE:') || err.message.startsWith('CUSTOM_MOVE:'))) {
      throw new Error(err.message.replace(/^(INSUFFICIENT_MOVE:|CUSTOM_MOVE:)/, '').trim());
    }
    handleFirestoreError(err, OperationType.WRITE, `move:${debugContext}`);
  }

  await logAudit({
    user: params.user,
    action: 'TRANSACTION_COMPANY_CHANGED',
    entityType: 'transaction',
    entityId: t.id,
    prevValue: resolvedOldCo.name,
    newValue: targetCo.name,
    reason: params.reason || 'Company reassignment',
    summary: `কোম্পানি পরিবর্তন: ${t.txNumber} (${t.itemName}) [${resolvedOldCo.shortName} → ${targetCo.shortName}]`,
  });
}

export async function deleteTransactionPermanently(params: {
  user: UserProfile;
  txRecord: InventoryTransaction;
  reason?: string;
}): Promise<void> {
  const t = params.txRecord;
  const co = getCompanyMeta(t.companyId);
  const qty = num(t.qtyScaled);

  try {
    await runTransaction(db, async (tx) => {
      const origRef = doc(db, 'transactions', t.id);
      const origSnap = await tx.get(origRef);
      if (!origSnap.exists()) {
        throw new Error('NOT_FOUND: এই লেনদেনটি আগেই ডিলিট করা হয়েছে।');
      }
      const live = origSnap.data() as InventoryTransaction;

      // If already reversed or a reversal log entry itself, remove cleanly without double-adjusting balances
      if (live.status === TxStatus.REVERSED || live.type === TxType.REVERSAL || live.type === TxType.ADJUSTMENT) {
        tx.delete(origRef);
        return;
      }

      if (live.type === TxType.TRANSFER) {
        if (!live.sourceLocationId || !live.destLocationId) {
          throw new Error('CUSTOM: ট্রান্সফারের গুদাম তথ্য পাওয়া যায়নি।');
        }
        const srcBalRef = doc(db, 'stockBalances', buildBalanceId(live.itemId, live.sourceLocationId, co.id));
        const dstBalRef = doc(db, 'stockBalances', buildBalanceId(live.itemId, live.destLocationId, co.id));
        const [srcSnap, dstSnap] = await Promise.all([tx.get(srcBalRef), tx.get(dstBalRef)]);
        if (dstSnap.exists()) {
          const dstCur = dstSnap.data() as StockBalance;
          const nextDst = num(dstCur.usableScaled) - qty;
          if (nextDst < 0) {
            throw new Error('CUSTOM: এই ট্রান্সফারের মাল গন্তব্য গুদাম থেকে আগেই খরচ হয়েছে—আগে সেটি ডিলিট/রিভার্স করুন।');
          }
          tx.update(dstBalRef, {
            ...(!dstCur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            usableScaled: nextDst,
            transferInScaled: Math.max(0, num(dstCur.transferInScaled) - qty),
            version: num(dstCur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }
        if (srcSnap.exists()) {
          const srcCur = srcSnap.data() as StockBalance;
          tx.update(srcBalRef, {
            ...(!srcCur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            usableScaled: num(srcCur.usableScaled) + qty,
            transferOutScaled: Math.max(0, num(srcCur.transferOutScaled) - qty),
            version: num(srcCur.version) + 1,
            updatedAt: serverTimestamp(),
          });
        }
        tx.delete(origRef);
        return;
      }

      const locId =
        live.type === TxType.PURCHASE || live.type === TxType.OPENING || live.type === TxType.RETURN
          ? live.destLocationId
          : live.sourceLocationId;

      if (locId) {
        const balRef = doc(db, 'stockBalances', buildBalanceId(live.itemId, locId, co.id));
        const balSnap = await tx.get(balRef);

        // If deleting a linked RETURN, also read parent ISSUE first (all reads before writes!)
        let parentIssueRef: ReturnType<typeof doc> | null = null;
        let parentIssueCur: InventoryTransaction | null = null;
        if (live.type === TxType.RETURN && live.refTxId) {
          parentIssueRef = doc(db, 'transactions', live.refTxId);
          const pSnap = await tx.get(parentIssueRef);
          if (pSnap.exists()) {
            parentIssueCur = pSnap.data() as InventoryTransaction;
          }
        }

        if (live.type === TxType.ISSUE && num(live.returnedQtyScaled) > 0) {
          throw new Error('CUSTOM: এই ইস্যুর বিপরীতে আগেই রিটার্ন এন্ট্রি রয়েছে—আগে সংশ্লিষ্ট রিটার্ন এন্ট্রিটি ডিলিট করুন।');
        }

        if (balSnap.exists()) {
          const cur = balSnap.data() as StockBalance;
          const balPatch: Record<string, unknown> = {
            ...(!cur.companyId ? { companyId: co.id, companyName: co.name } : {}),
            version: num(cur.version) + 1,
            updatedAt: serverTimestamp(),
          };

          if (live.type === TxType.PURCHASE || live.type === TxType.OPENING) {
            const nextUsable = num(cur.usableScaled) - qty;
            if (nextUsable < 0) {
              throw new Error(
                'CUSTOM: এই ক্রয়ের কিছু মাল আগেই ইস্যু বা খরচ করা হয়েছে—আগে সংশ্লিষ্ট ইস্যু/খরচ এন্ট্রিটি ডিলিট বা রিভার্স করুন।'
              );
            }
            balPatch.usableScaled = nextUsable;
            if (live.type === TxType.PURCHASE) {
              balPatch.purchasedScaled = Math.max(0, num(cur.purchasedScaled) - qty);
            } else {
              balPatch.openingScaled = Math.max(0, num(cur.openingScaled) - qty);
            }
          } else if (live.type === TxType.ISSUE) {
            balPatch.usableScaled = num(cur.usableScaled) + qty;
            balPatch.issuedScaled = Math.max(0, num(cur.issuedScaled) - qty);
            if (live.isReturnable) {
              balPatch.outstandingReturnableScaled = Math.max(0, num(cur.outstandingReturnableScaled) - qty);
            }
          } else if (live.type === TxType.RETURN) {
            const isDmg = live.condition === 'damaged' || live.condition === 'unusable';
            if (isDmg) {
              const nextDmg = num(cur.damagedBucketScaled) - qty;
              if (nextDmg < 0) {
                throw new Error('CUSTOM: ক্ষতিগ্রস্ত ব্যালেন্স পর্যাপ্ত নেই, তাই ডিলিট করা যাচ্ছে না।');
              }
              balPatch.damagedBucketScaled = nextDmg;
              balPatch.returnedDamagedScaled = Math.max(0, num(cur.returnedDamagedScaled) - qty);
            } else {
              const nextUsable = num(cur.usableScaled) - qty;
              if (nextUsable < 0) {
                throw new Error('CUSTOM: এই রিটার্নের মাল আগেই ইস্যু হয়ে গেছে—আগে সেই ইস্যু এন্ট্রিটি ডিলিট করুন।');
              }
              balPatch.usableScaled = nextUsable;
              balPatch.returnedGoodScaled = Math.max(0, num(cur.returnedGoodScaled) - qty);
            }
            balPatch.outstandingReturnableScaled = num(cur.outstandingReturnableScaled) + qty;
          } else {
            // DAMAGE / LOST / UNUSABLE / CONSUMED / WRITE_OFF
            balPatch.usableScaled = num(cur.usableScaled) + qty;
            if (live.type === TxType.DAMAGE || live.type === TxType.UNUSABLE) {
              balPatch.damagedScaled = Math.max(0, num(cur.damagedScaled) - qty);
              balPatch.damagedBucketScaled = Math.max(0, num(cur.damagedBucketScaled) - qty);
            } else if (live.type === TxType.LOST || live.type === TxType.WRITE_OFF) {
              balPatch.lostScaled = Math.max(0, num(cur.lostScaled) - qty);
            } else {
              balPatch.consumedScaled = Math.max(0, num(cur.consumedScaled) - qty);
            }
          }

          tx.update(balRef, balPatch);
        }

        if (parentIssueRef && parentIssueCur) {
          tx.update(parentIssueRef, {
            returnedQtyScaled: Math.max(0, num(parentIssueCur.returnedQtyScaled) - qty),
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.delete(origRef);
    });
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('CUSTOM:') || err.message.startsWith('NOT_FOUND:'))) {
      throw new Error(err.message.replace(/^(CUSTOM:|NOT_FOUND:)/, '').trim());
    }
    handleFirestoreError(err, OperationType.DELETE, `transactions/${t.id}`);
  }

  await logAudit({
    user: params.user,
    action: 'TRANSACTION_DELETED',
    entityType: 'transaction',
    entityId: t.id,
    prevValue: `${t.txNumber} | ${t.type} | ${t.itemName} | ${unscaleQty(qty)} ${t.unit} | ${co.name}`,
    reason: params.reason?.trim() || 'Deleted wrong entry',
    summary: `[${co.shortName}] ভুল লেনদেন ডিলিট করা হয়েছে: ${t.txNumber} (${t.itemName})`,
  });
}

export function isMasterRecordReferenced(
  record: MasterRecord,
  items: InventoryItem[],
  transactions: InventoryTransaction[]
): boolean {
  if (record.type === MasterType.CATEGORY) {
    return items.some((i) => i.categoryId === record.id || i.categoryName === record.name);
  }
  if (record.type === MasterType.WAREHOUSE || record.type === MasterType.OFFICE) {
    return transactions.some(
      (t) => t.sourceLocationId === record.id || t.destLocationId === record.id
    );
  }
  if (record.type === MasterType.VESSEL) {
    return transactions.some((t) => t.vesselId === record.id || t.vesselName === record.name);
  }
  if (record.type === MasterType.GHAT) {
    return transactions.some((t) => t.ghatId === record.id || t.ghatName === record.name);
  }
  if (record.type === MasterType.SUPPLIER || record.type === MasterType.SHOP) {
    return transactions.some((t) => t.supplierId === record.id || t.supplierName === record.name);
  }
  return false;
}

export function isUnitReferenced(unit: MeasurementUnit, items: InventoryItem[]): boolean {
  return items.some(
    (i) =>
      i.baseUnitCode === unit.code ||
      i.alternateUnits?.some((a) => a.unitCode === unit.code)
  );
}
