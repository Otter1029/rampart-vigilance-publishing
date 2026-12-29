// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { ScanDispatcher } from "../src/lib/device-adapters/scan-dispatcher";

const ROOT = path.resolve(__dirname, "..");

describe("floor camera lookup", () => {
  it("keeps the camera effect tied to open state and holds a looked-up barcode", async () => {
    const floor = await readFile(path.join(ROOT, "src/components/m3/floor/FloorScanPanel.tsx"), "utf8");
    expect(floor).toContain("}, [cameraOpen]);");
    expect(floor).not.toContain("[cameraOpen, continuous, queueScan]");
    expect(floor).toContain("queueScanRef.current");
    expect(floor).toContain('source === "camera"');
    expect(floor).toContain('cameraError.replace(/\\.+$/, "")');
    expect(floor).toContain('type="submit"');
    expect(floor).toContain('mode === "lookup" ? (lookupBusy ? "Looking up…" : "Look Up") : "Add"');
    expect(floor).toContain("lookupNote");

    const dispatcher = new ScanDispatcher(800);
    const first = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-29T16:00:00Z" }, 1000);
    const held = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-29T16:00:02Z" }, 3000);
    dispatcher.cameraMiss();
    const again = dispatcher.accept({ raw_barcode: "9780306809422", source: "camera", captured_at: "2026-12-29T16:00:04Z" }, 5000);
    expect(first?.normalized_isbn13).toBe("9780306809422");
    expect(held).toBeNull();
    expect(again?.normalized_isbn13).toBe("9780306809422");
  });

  it("leaves stock unchanged when the lookup route reads a barcode", async () => {
    await ensureStoreReady();
    const store = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ('user:dev', $1, 'OWNER', 'Dev Viewer')
       on conflict (user_sub, store_id) do nothing`,
      [store!.id],
    );
    const before = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and isbn_13 = '9780306809422' order by qty_on_hand desc limit 1`,
      [store!.id],
    );
    const { POST } = await import("../src/app/api/lookup/route");
    const response = await POST(new Request("http://127.0.0.1:43123/api/lookup?store=the-printed-page-ingram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:43123",
        host: "127.0.0.1:43123",
        "x-cypressbound-csrf": "cypressbound",
      },
      body: JSON.stringify({ code: "9780306809422" }),
    }));
    expect(response.status, await response.clone().text()).toBe(200);
    const after = await sqlOne<{ qty_on_hand: number }>(
      `select qty_on_hand from catalog_items where store_id = $1 and isbn_13 = '9780306809422' order by qty_on_hand desc limit 1`,
      [store!.id],
    );
    expect(after?.qty_on_hand).toBe(before?.qty_on_hand);
  });
});
