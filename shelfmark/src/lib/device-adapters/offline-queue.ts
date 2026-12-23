// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export type PendingScan = {
  idempotency_key: string;
  store_id: string;
  bay_code: string;
  shelf_code: string;
  raw_barcode: string;
  normalized_isbn13: string | null;
  code_type: string;
  qty_delta: number;
  source: "camera" | "hid_wedge" | "manual";
  scanned_by: string;
  scanned_at: string;
  sync_status: "QUEUED" | "SYNCING" | "SYNCED" | "NEEDS_REVIEW";
  retry_count: number;
  last_error: string | null;
  review_reason: string | null;
};

const DB_NAME = "cypressbound_offline_v1";
const STORE = "pending_scans";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "idempotency_key" });
        store.createIndex("by_sync_status", ["sync_status", "scanned_at"]);
        store.createIndex("by_store_shelf", ["store_id", "shelf_code"]);
        store.createIndex("by_barcode", ["store_id", "normalized_isbn13"]);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the offline scan queue."));
  });
}

function requestAsPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Offline queue request failed."));
  });
}

export async function putPendingScan(scan: PendingScan): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  await requestAsPromise(tx.objectStore(STORE).put(scan));
  db.close();
}

export async function listPendingScans(storeId: string): Promise<PendingScan[]> {
  const db = await openDb();
  const rows = await requestAsPromise(db.transaction(STORE, "readonly").objectStore(STORE).getAll()) as PendingScan[];
  db.close();
  return rows.filter((row) => row.store_id === storeId).sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
}

export async function updatePendingScan(scan: PendingScan): Promise<void> {
  await putPendingScan(scan);
}

export async function removePendingScan(key: string): Promise<void> {
  const db = await openDb();
  await requestAsPromise(db.transaction(STORE, "readwrite").objectStore(STORE).delete(key));
  db.close();
}

export async function recoverInterruptedScans(now = Date.now()): Promise<void> {
  const db = await openDb();
  const rows = await requestAsPromise(db.transaction(STORE, "readonly").objectStore(STORE).getAll()) as PendingScan[];
  db.close();
  for (const row of rows) {
    if (row.sync_status === "SYNCING" && now - Date.parse(row.scanned_at) > 60_000) {
      await putPendingScan({ ...row, sync_status: "QUEUED" });
    }
    if (row.sync_status === "SYNCED" && now - Date.parse(row.scanned_at) > 24 * 60 * 60 * 1000) {
      await removePendingScan(row.idempotency_key);
    }
  }
}

export function pendingCount(rows: PendingScan[]): number {
  return rows.filter((row) => row.sync_status === "QUEUED" || row.sync_status === "SYNCING" || row.sync_status === "NEEDS_REVIEW").length;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
