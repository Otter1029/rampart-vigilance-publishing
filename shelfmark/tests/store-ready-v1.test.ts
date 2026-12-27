// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAMERA_SCAN_COOLDOWN_MS, shouldAcceptCameraScan } from "../src/components/CameraScan";
import { listPublicChannelsBySlug } from "../src/lib/channels";
import { sql, sqlOne } from "../src/lib/db";
import {
  clearSyncedScans,
  enqueueScan,
  readScanQueue,
  scanQueueKey,
  scanQueueLabel,
  shouldQueueScanFailure,
  type QueuedScanPayload,
} from "../src/lib/offline-scan-queue";
import { ensureStoreReady } from "../src/lib/seed";

const ROOT = path.resolve(__dirname, "..");

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    dump: () => [...data.entries()],
  };
}

function sampleScan(storeId: string, key: string): QueuedScanPayload {
  return {
    store_id: storeId,
    idempotency_key: key,
    client_scan_id: key,
    action: "COUNT_ADD",
    raw_barcode: "9780143127741",
    normalized_isbn13: "9780143127741",
    code_type: "ISBN13",
    qty_delta: 1,
    shelf_code: "TEX-01-A",
    source: "camera",
    scanned_at: "2026-12-29T15:00:00.000Z",
  };
}

describe("store-ready scan helpers", () => {
  it("keeps a 1.5s same-barcode cooldown for continuous camera reads", () => {
    expect(CAMERA_SCAN_COOLDOWN_MS).toBe(1500);
    expect(shouldAcceptCameraScan(null, "9780143127741", 1_000)).toBe(true);
    expect(shouldAcceptCameraScan({ code: "9780143127741", at: 1_000 }, "9780143127741", 2_499)).toBe(false);
    expect(shouldAcceptCameraScan({ code: "9780143127741", at: 1_000 }, "9780143127741", 2_500)).toBe(true);
    expect(shouldAcceptCameraScan({ code: "9780143127741", at: 1_000 }, "9780061120084", 1_100)).toBe(true);
  });

  it("queues failed scans per store and clears them only after a confirmed sync", () => {
    const storage = memoryStorage();
    const storeA = "store-a";
    const storeB = "store-b";
    enqueueScan(storeA, sampleScan(storeA, "scan-1"), storage);
    enqueueScan(storeA, sampleScan(storeA, "scan-1"), storage);
    enqueueScan(storeA, sampleScan(storeA, "scan-2"), storage);
    enqueueScan(storeB, sampleScan(storeB, "scan-1"), storage);
    enqueueScan(storeA, sampleScan(storeB, "scan-cross"), storage);

    expect(readScanQueue(storeA, storage).map((row) => row.idempotency_key)).toEqual(["scan-1", "scan-2"]);
    expect(readScanQueue(storeB, storage).map((row) => row.idempotency_key)).toEqual(["scan-1"]);
    expect(scanQueueKey(storeA)).toBe("cypressbound-scan-queue:store-a");
    expect(scanQueueLabel(2)).toBe("2 scan(s) waiting to sync");
    expect(shouldQueueScanFailure({ online: false })).toBe(true);
    expect(shouldQueueScanFailure({ online: true, status: 503 })).toBe(true);
    expect(shouldQueueScanFailure({ online: true, error: new TypeError("Failed to fetch") })).toBe(true);
    expect(shouldQueueScanFailure({ online: true, status: 400 })).toBe(false);

    const stored = JSON.stringify(storage.dump());
    expect(stored).not.toMatch(/password|secret|token|csrf/i);

    expect(readScanQueue(storeA, storage)).toHaveLength(2);
    clearSyncedScans(storeA, ["scan-1"], storage);
    expect(readScanQueue(storeA, storage).map((row) => row.idempotency_key)).toEqual(["scan-2"]);
    clearSyncedScans(storeA, ["scan-2"], storage);
    expect(readScanQueue(storeA, storage)).toEqual([]);
    expect(readScanQueue(storeB, storage)).toHaveLength(1);
  });

  it("keeps the camera toggle and retry badge copy in the scan workspace", async () => {
    const camera = await readFile(path.join(ROOT, "src/components/CameraScan.tsx"), "utf8");
    const floor = await readFile(path.join(ROOT, "src/components/m3/floor/FloorScanPanel.tsx"), "utf8");
    expect(camera).toContain("Keep camera open");
    expect(camera).toContain("Scanned {scanned}");
    expect(camera).toContain("useState(false)");
    expect(floor).toContain("Retry sync");
    expect(floor).toContain("scanQueueLabel");
    expect(floor).toContain('addEventListener("online"');
  });

  it("returns public Website and Facebook links for an open store and none for a closed store", async () => {
    await ensureStoreReady();
    const open = await listPublicChannelsBySlug("the-printed-page-ingram");
    expect(open.map((row) => row.label).sort()).toEqual(["Facebook", "Website"]);
    expect(open.map((row) => row.url).sort()).toEqual([
      "https://www.facebook.com/profile.php?id=61575443351931",
      "https://www.theprintedpage-ingram.com/",
    ]);

    const closedSlug = `closed-channels-${Date.now()}`;
    const closed = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address, closed_at)
       values ($1, 'Closed Channel Books', 'Closed Channel Books', '9 Closed Street', now())
       returning id`,
      [closedSlug],
    );
    await sql(
      `insert into store_channels (store_id, kind, label, url, is_public, is_enabled, sort_order)
       values ($1, 'WEBSITE', 'Website', 'https://example.com/closed-books', true, true, 1)`,
      [closed!.id],
    );
    expect(await listPublicChannelsBySlug(closedSlug)).toEqual([]);
    expect(await listPublicChannelsBySlug("missing-store-slug")).toEqual([]);
    await sql(`delete from stores where id = $1`, [closed!.id]);
  });
});
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
