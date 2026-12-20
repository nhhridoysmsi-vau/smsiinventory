import { openDB, IDBPDatabase } from 'idb';
import { OfflineDraft, OfflineSyncStatus } from '../types/erp';

const STORE_NAME = 'drafts';

function dbNameForUser(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'anon';
  return `smsi_inventory_pro_${safe}`;
}

async function getUserDb(userId: string): Promise<IDBPDatabase> {
  return openDB(dbNameForUser(userId), 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('status', 'status');
        store.createIndex('updatedAt', 'updatedAt');
      }
    },
  });
}

export async function saveOfflineDraft(draft: OfflineDraft): Promise<void> {
  const db = await getUserDb(draft.userId);
  await db.put(STORE_NAME, { ...draft, updatedAt: Date.now() });
}

export async function listOfflineDrafts(userId: string): Promise<OfflineDraft[]> {
  try {
    const db = await getUserDb(userId);
    const items = (await db.getAll(STORE_NAME)) as OfflineDraft[];
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function updateOfflineDraftStatus(
  userId: string,
  id: string,
  status: OfflineSyncStatus,
  errorMessage?: string
): Promise<void> {
  const db = await getUserDb(userId);
  const existing = (await db.get(STORE_NAME, id)) as OfflineDraft | undefined;
  if (!existing) return;
  await db.put(STORE_NAME, {
    ...existing,
    status,
    errorMessage,
    updatedAt: Date.now(),
  });
}

export async function deleteOfflineDraft(userId: string, id: string): Promise<void> {
  const db = await getUserDb(userId);
  await db.delete(STORE_NAME, id);
}

export async function countUnsyncedDrafts(userId: string): Promise<number> {
  const drafts = await listOfflineDrafts(userId);
  return drafts.filter((d) => d.status !== 'synced').length;
}
