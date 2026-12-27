// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type QueuedScanPayload = {
  store_id: string;
  idempotency_key: string;
  client_scan_id: string;
  action: "COUNT_ADD";
  raw_barcode: string;
  normalized_isbn13: string | null;
  code_type: string;
  qty_delta: number;
  shelf_code: string;
  source: string;
  scanned_at: string;
};

type ScanStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function scanQueueKey(storeId: string): string {
  return `cypressbound-scan-queue:${storeId}`;
}

function browserStorage(): ScanStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readScanQueue(storeId: string, storage: ScanStorage | null = browserStorage()): QueuedScanPayload[] {
  if (!storage || !storeId) return [];
  try {
    const raw = storage.getItem(scanQueueKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is QueuedScanPayload => {
      if (!row || typeof row !== "object") return false;
      const item = row as QueuedScanPayload;
      return item.store_id === storeId && typeof item.idempotency_key === "string" && typeof item.raw_barcode === "string";
    });
  } catch {
    return [];
  }
}

function writeScanQueue(storeId: string, rows: QueuedScanPayload[], storage: ScanStorage | null): void {
  if (!storage || !storeId) return;
  if (rows.length === 0) storage.removeItem(scanQueueKey(storeId));
  else storage.setItem(scanQueueKey(storeId), JSON.stringify(rows));
}

export function enqueueScan(storeId: string, payload: QueuedScanPayload, storage: ScanStorage | null = browserStorage()): QueuedScanPayload[] {
  if (payload.store_id !== storeId) return readScanQueue(storeId, storage);
  const rows = readScanQueue(storeId, storage);
  if (rows.some((row) => row.idempotency_key === payload.idempotency_key)) return rows;
  const next = [...rows, payload];
  writeScanQueue(storeId, next, storage);
  return next;
}

export function removeScanFromQueue(storeId: string, idempotencyKey: string, storage: ScanStorage | null = browserStorage()): QueuedScanPayload[] {
  const next = readScanQueue(storeId, storage).filter((row) => row.idempotency_key !== idempotencyKey);
  writeScanQueue(storeId, next, storage);
  return next;
}

export function shouldQueueScanFailure(input: { online: boolean; status?: number; error?: unknown }): boolean {
  if (!input.online) return true;
  if (input.status === 503) return true;
  return input.error instanceof TypeError;
}

export function clearSyncedScans(
  storeId: string,
  idempotencyKeys: string[],
  storage: ScanStorage | null = browserStorage(),
): QueuedScanPayload[] {
  const drop = new Set(idempotencyKeys);
  const next = readScanQueue(storeId, storage).filter((row) => !drop.has(row.idempotency_key));
  writeScanQueue(storeId, next, storage);
  return next;
}

export function scanQueueLabel(count: number): string {
  return `${count} scan(s) waiting to sync`;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
