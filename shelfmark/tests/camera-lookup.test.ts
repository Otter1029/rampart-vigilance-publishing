// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
/** @vitest-environment happy-dom */
import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { CAMERA_HOLD_RELEASE_MS, ScanDispatcher } from "../src/lib/device-adapters/scan-dispatcher";
import type { ScannerAdapter } from "../src/lib/device-adapters/scanner";

const ISBN = "9780306809422";

type ScanHandler = (event: { raw_barcode: string; source: "camera"; captured_at: string }) => void;

function cameraEvent(at: number) {
  return { raw_barcode: ISBN, source: "camera" as const, captured_at: new Date(at).toISOString() };
}

describe("floor camera hold", () => {
  it("counts one scan when frames miss intermittently over several seconds", () => {
    const dispatcher = new ScanDispatcher(800, CAMERA_HOLD_RELEASE_MS);
    const accepted: number[] = [];
    for (let at = 0; at <= 4000; at += 200) {
      if (at > 0 && at % 600 === 0) {
        dispatcher.cameraMiss(at);
        continue;
      }
      if (dispatcher.accept(cameraEvent(at), at)) accepted.push(at);
    }
    expect(accepted).toEqual([0]);
  });

  it("counts a second copy after the barcode leaves the frame for the full hold period", () => {
    const dispatcher = new ScanDispatcher(800, CAMERA_HOLD_RELEASE_MS);
    expect(dispatcher.accept(cameraEvent(1000), 1000)?.normalized_isbn13).toBe(ISBN);
    dispatcher.cameraMiss(1600);
    expect(dispatcher.accept(cameraEvent(1800), 1800)).toBeNull();
    dispatcher.cameraMiss(1800 + CAMERA_HOLD_RELEASE_MS);
    expect(dispatcher.accept(cameraEvent(1800 + CAMERA_HOLD_RELEASE_MS), 1800 + CAMERA_HOLD_RELEASE_MS)?.normalized_isbn13).toBe(ISBN);
  });

  it("lets the same book count again after the camera hold is reset", () => {
    const dispatcher = new ScanDispatcher(800, CAMERA_HOLD_RELEASE_MS);
    expect(dispatcher.accept(cameraEvent(1000), 1000)?.normalized_isbn13).toBe(ISBN);
    expect(dispatcher.accept(cameraEvent(1200), 1200)).toBeNull();
    dispatcher.resetCameraHold();
    expect(dispatcher.accept(cameraEvent(1300), 1300)?.normalized_isbn13).toBe(ISBN);
  });
});

describe("floor camera panel", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let onScan: ScanHandler | null = null;
  let startCount = 0;

  afterEach(() => {
    root?.unmount();
    host?.remove();
    root = null;
    host = null;
    onScan = null;
    startCount = 0;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function mountPanel(startImpl: ScannerAdapter["start"]) {
    vi.resetModules();
    vi.doMock("../src/lib/device-adapters/scanner", async () => {
      const actual = await vi.importActual<typeof import("../src/lib/device-adapters/scanner")>("../src/lib/device-adapters/scanner");
      return {
        ...actual,
        createCameraScannerAdapter: async () => ({
          id: "web-barcode-detector",
          isSupported: async () => true,
          getCapabilities: () => ({ torch: false, continuousFocus: false, nativeOverlay: false }),
          start: async (...args: Parameters<ScannerAdapter["start"]>) => {
            startCount += 1;
            onScan = args[1] as ScanHandler;
            return startImpl(...args);
          },
          stop: async () => undefined,
          setTorch: async () => undefined,
        }),
      };
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { results: [] } }), { status: 200 })));
    const { FloorScanPanel } = await import("../src/components/m3/floor/FloorScanPanel");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    function Harness() {
      const [tick, setTick] = useState(0);
      return createElement("div", null,
        createElement("button", { type: "button", onClick: () => setTick((value) => value + 1) }, `rerender-${tick}`),
        createElement(FloorScanPanel, {
          storeId: "store-camera",
          storeQuery: "store=the-printed-page-ingram",
          operator: "QA",
          onSynced: () => undefined,
          onError: () => undefined,
          onScanned: () => undefined,
          onLookup: () => undefined,
        }),
      );
    }

    root.render(createElement(Harness));
    await vi.waitFor(() => {
      expect(host?.textContent).toContain("Scan the floor");
    });
  }

  it("shows the camera error when permission is denied", async () => {
    await mountPanel(async (_container, _onScan, onError) => {
      onError(new Error("Permission denied"));
      return false;
    });
    host!.querySelector<HTMLButtonElement>("button.camera-toggle")!.click();
    await vi.waitFor(() => {
      expect(host?.textContent).toContain("Permission denied");
      expect(host?.textContent).toContain("Type the ISBN or use a USB scanner.");
    });
  });

  it("does not restart the camera when the parent re-renders", async () => {
    await mountPanel(async () => true);
    host!.querySelector<HTMLButtonElement>("button.camera-toggle")!.click();
    await vi.waitFor(() => expect(startCount).toBe(1));
    host!.querySelector<HTMLButtonElement>("button")!.click();
    await vi.waitFor(() => expect(host?.textContent).toContain("rerender-1"));
    expect(startCount).toBe(1);
  });

  it("counts the same book again after the camera is closed and reopened", async () => {
    await mountPanel(async () => true);
    const toggle = () => host!.querySelector<HTMLButtonElement>("button.camera-toggle")!.click();
    toggle();
    await vi.waitFor(() => expect(onScan).toBeTruthy());
    onScan!({ raw_barcode: ISBN, source: "camera", captured_at: new Date().toISOString() });
    await vi.waitFor(() => expect(host?.textContent).toContain("Bay Count (TEX-01-A): 1 scanned."));
    onScan!({ raw_barcode: ISBN, source: "camera", captured_at: new Date().toISOString() });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(host?.textContent).toContain("Bay Count (TEX-01-A): 1 scanned.");
    toggle();
    await vi.waitFor(() => expect(host?.textContent).toContain("Camera Scan"));
    toggle();
    await vi.waitFor(() => expect(startCount).toBe(2));
    onScan!({ raw_barcode: ISBN, source: "camera", captured_at: new Date().toISOString() });
    await vi.waitFor(() => expect(host?.textContent).toContain("Bay Count (TEX-01-A): 2 scanned."));
  });
});

describe("floor lookup stock", () => {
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
