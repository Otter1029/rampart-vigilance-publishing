// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { csrfFetch } from "@/lib/csrf-fetch";
import { useCallback, useEffect, useRef, useState } from "react";
import { createCameraScannerAdapter, type ScannerAdapter } from "@/lib/device-adapters/scanner";
import { confirmScanFeedback } from "@/lib/device-adapters/haptics";
import { ScanDispatcher } from "@/lib/device-adapters/scan-dispatcher";
import {
  listPendingScans,
  pendingCount,
  putPendingScan,
  recoverInterruptedScans,
  removePendingScan,
  updatePendingScan,
  type PendingScan,
} from "@/lib/device-adapters/offline-queue";
import { FLOOR_SECTIONS, HOLD_BINS, nextShelfCode, shelfCodesForSection } from "@/lib/shelf-codes";
import { normalizeFloorScan } from "@/lib/floor-scan";
import {
  clearSyncedScans,
  enqueueScan,
  readScanQueue,
  scanQueueLabel,
  shouldQueueScanFailure,
  type QueuedScanPayload,
} from "@/lib/offline-scan-queue";
import { isStandaloneDisplay, wakeLockSupported } from "@/lib/pwa";

type Toast = { text: string; key: string };

function queuedPayload(row: PendingScan, storeId: string): QueuedScanPayload {
  return {
    store_id: storeId,
    idempotency_key: row.idempotency_key,
    client_scan_id: row.idempotency_key,
    action: "COUNT_ADD",
    raw_barcode: row.raw_barcode,
    normalized_isbn13: row.normalized_isbn13,
    code_type: row.code_type,
    qty_delta: row.qty_delta,
    shelf_code: row.shelf_code,
    source: row.source,
    scanned_at: row.scanned_at,
  };
}

export function FloorScanPanel({
  storeId,
  storeQuery,
  operator,
  onSynced,
  onError,
  onScanned,
  onLookup,
  lookupBusy = false,
  lookupNote = "",
}: {
  storeId: string;
  storeQuery: string;
  operator: string;
  onSynced: () => void;
  onError: (value: string) => void;
  onScanned: () => void;
  onLookup?: (value: string) => void;
  lookupBusy?: boolean;
  lookupNote?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraHost = useRef<HTMLDivElement>(null);
  const adapterRef = useRef<ScannerAdapter | null>(null);
  const dispatcher = useRef(new ScanDispatcher(800));
  const [code, setCode] = useState("");
  const [shelf, setShelf] = useState("TEX-01-A");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [continuous, setContinuous] = useState(true);
  const [torch, setTorch] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [muted, setMuted] = useState(false);
  const [online, setOnline] = useState(true);
  const [rows, setRows] = useState<PendingScan[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [bayCount, setBayCount] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [vintageOpen, setVintageOpen] = useState(false);
  const [vintageTab, setVintageTab] = useState<"manual" | "isbn">("manual");
  const [vintage, setVintage] = useState({ title: "", author: "", price: "500", year: "", binding: "", hold: false, isbn: "" });
  const [cameraError, setCameraError] = useState("");
  const [mode, setMode] = useState<"bay" | "lookup">("bay");
  const [rapid, setRapid] = useState(true);
  const [duplicateNote, setDuplicateNote] = useState("");
  const [wakeWanted, setWakeWanted] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [wakeNote, setWakeNote] = useState("");
  const [offlineReady, setOfflineReady] = useState(false);
  const [installReady, setInstallReady] = useState(false);
  const [installed, setInstalled] = useState(false);
  const lastScan = useRef<{ key: string; at: number } | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const installEvent = useRef<{ prompt: () => Promise<void> } | null>(null);

  const refreshQueue = useCallback(async () => {
    const next = await listPendingScans(storeId);
    setRows(next);
    setWaiting(readScanQueue(storeId).length);
    return next;
  }, [storeId]);

  const rememberWaiting = useCallback((pending: PendingScan[]) => {
    for (const row of pending) enqueueScan(storeId, queuedPayload(row, storeId));
    setWaiting(readScanQueue(storeId).length);
  }, [storeId]);

  const flushWaitingScans = useCallback(async () => {
    if (!navigator.onLine) return;
    const queued = readScanQueue(storeId).slice(0, 50);
    if (queued.length === 0) {
      setWaiting(0);
      return;
    }
    try {
      const response = await csrfFetch(`/api/v1/inventory/scans/batch?${storeQuery}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-store-id": storeId,
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          store_id: storeId,
          scans: queued.map((row) => ({
            idempotency_key: row.idempotency_key,
            client_scan_id: row.client_scan_id,
            action: row.action,
            raw_barcode: row.raw_barcode,
            normalized_isbn13: row.normalized_isbn13,
            code_type: row.code_type,
            qty_delta: row.qty_delta,
            shelf_code: row.shelf_code,
            source: row.source,
            scanned_at: row.scanned_at,
          })),
        }),
      });
      if (response.ok) clearSyncedScans(storeId, queued.map((row) => row.idempotency_key));
    } catch {
      /* keep the queue until the server confirms */
    }
    setWaiting(readScanQueue(storeId).length);
  }, [storeId, storeQuery]);

  const syncNow = useCallback(async () => {
    const pending = (await listPendingScans(storeId)).filter((row) => row.sync_status === "QUEUED").slice(0, 50);
    if (!navigator.onLine) {
      rememberWaiting(pending);
      return;
    }
    if (pending.length === 0) return;
    for (const row of pending) await updatePendingScan({ ...row, sync_status: "SYNCING" });
    try {
      const response = await csrfFetch(`/api/v1/inventory/scans/batch?${storeQuery}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-store-id": storeId,
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          store_id: storeId,
          scans: pending.map((row) => ({
            idempotency_key: row.idempotency_key,
            client_scan_id: row.idempotency_key,
            action: "COUNT_ADD",
            raw_barcode: row.raw_barcode,
            normalized_isbn13: row.normalized_isbn13,
            code_type: row.code_type,
            qty_delta: row.qty_delta,
            shelf_code: row.shelf_code,
            source: row.source,
            scanned_at: row.scanned_at,
          })),
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: { results?: Array<{ idempotency_key: string; status: string; review_reason?: string | null; title?: string | null }> };
        error?: { message?: string };
      } | null;
      if (!response.ok || !payload?.data?.results) {
        for (const row of pending) {
          await updatePendingScan({ ...row, sync_status: response.status >= 500 || !response.ok ? "QUEUED" : "NEEDS_REVIEW", retry_count: row.retry_count + 1, last_error: payload?.error?.message || "Sync failed." });
        }
        if (shouldQueueScanFailure({ online: navigator.onLine, status: response.status })) rememberWaiting(pending);
        await refreshQueue();
        return;
      }
      for (const result of payload.data.results) {
        const row = pending.find((item) => item.idempotency_key === result.idempotency_key);
        if (!row) continue;
        if (result.status === "REJECTED") {
          await updatePendingScan({ ...row, sync_status: "NEEDS_REVIEW", review_reason: "CONFLICT", last_error: "Scan rejected." });
        } else if (result.status === "NEEDS_REVIEW") {
          await updatePendingScan({ ...row, sync_status: "NEEDS_REVIEW", review_reason: result.review_reason ?? "METADATA_MISS" });
        } else {
          await updatePendingScan({ ...row, sync_status: "SYNCED" });
        }
      }
      clearSyncedScans(storeId, pending.map((row) => row.idempotency_key));
      await refreshQueue();
      onSynced();
    } catch (error) {
      for (const row of pending) {
        await updatePendingScan({ ...row, sync_status: "QUEUED", retry_count: row.retry_count + 1, last_error: error instanceof Error ? error.message : "Offline" });
      }
      if (shouldQueueScanFailure({ online: navigator.onLine, error })) rememberWaiting(pending);
      await refreshQueue();
    }
  }, [onSynced, refreshQueue, rememberWaiting, storeId, storeQuery]);

  const queueScan = useCallback(async (raw: string, source: PendingScan["source"]) => {
    if (mode === "lookup") {
      if (source === "camera") {
        const held = dispatcher.current.accept({ raw_barcode: raw, source, captured_at: new Date().toISOString() });
        if (!held) return;
      }
      onLookup?.(raw);
      setCode("");
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const dispatched = dispatcher.current.accept({ raw_barcode: raw, source, captured_at: new Date().toISOString() });
    if (!dispatched) return;
    if (dispatched.rejected) {
      confirmScanFeedback(false, muted);
      onError(dispatched.reason || "That barcode could not be read.");
      return;
    }
    if (dispatched.nonIsbnUpc) onError("Non-ISBN UPC — check inside front cover for 978 barcode.");
    else if (dispatched.code_type === "PLU") {
      setToast({ key: `plu-${dispatched.raw_barcode}`, text: `PLU ${dispatched.raw_barcode} · matching shelf item or sending to review` });
    } else if (!dispatched.normalized_isbn13 && dispatched.code_type !== "UNBARCODED") {
      onError("Non-ISBN / non-PLU code. Type the shelf SKU or use No Barcode / Vintage.");
    }
    const scanKey = dispatched.normalized_isbn13 || dispatched.raw_barcode;
    if (lastScan.current && lastScan.current.key === scanKey && Date.now() - lastScan.current.at > 800) {
      setDuplicateNote(`Duplicate scan · ${scanKey} was already counted this session. Undo the last scan if this was the same copy.`);
    } else {
      setDuplicateNote("");
    }
    lastScan.current = { key: scanKey, at: Date.now() };
    const scan: PendingScan = {
      idempotency_key: crypto.randomUUID(),
      store_id: storeId,
      bay_code: shelf.split("-").slice(0, 2).join("-"),
      shelf_code: shelf,
      raw_barcode: dispatched.raw_barcode,
      normalized_isbn13: dispatched.normalized_isbn13,
      code_type: dispatched.code_type,
      qty_delta: 1,
      source,
      scanned_by: operator,
      scanned_at: new Date().toISOString(),
      sync_status: dispatched.code_type === "UNBARCODED" ? "NEEDS_REVIEW" : "QUEUED",
      retry_count: 0,
      last_error: null,
      review_reason: dispatched.code_type === "UNBARCODED" ? "UNBARCODED_TOTE" : null,
    };
    await putPendingScan(scan);
    if (!navigator.onLine) enqueueScan(storeId, queuedPayload(scan, storeId));
    confirmScanFeedback(true, muted);
    setBayCount((value) => value + 1);
    setToast({
      key: scan.idempotency_key,
      text: navigator.onLine
        ? `+1 · ${dispatched.normalized_isbn13 || dispatched.raw_barcode} · Bay ${shelf}`
        : `Queued offline · ${dispatched.normalized_isbn13 || dispatched.raw_barcode} · Bay ${shelf}`,
    });
    onScanned();
    await refreshQueue();
    if (navigator.onLine) void syncNow();
    window.setTimeout(() => setToast((current) => (current?.key === scan.idempotency_key ? null : current)), 5000);
  }, [mode, muted, onError, onLookup, onScanned, operator, refreshQueue, shelf, storeId, syncNow]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setVintageOpen(false);
      setQueueOpen(false);
      setPickerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(`cypressbound-shelf-${storeId}`);
    if (saved) setShelf(saved);
    setOnline(navigator.onLine);
    void navigator.storage?.persist?.();
    setWaiting(readScanQueue(storeId).length);
    void recoverInterruptedScans().then(() => refreshQueue()).then(() => {
      if (navigator.onLine) void syncNow().then(() => flushWaitingScans());
    });
    const onOnline = () => { setOnline(true); void syncNow().then(() => flushWaitingScans()); };
    const onOffline = () => setOnline(false);
    const onVisible = () => { if (document.visibilityState === "visible") void syncNow(); };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => { if (navigator.onLine) void syncNow().then(() => flushWaitingScans()); }, 30000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [flushWaitingScans, refreshQueue, storeId, syncNow]);

  useEffect(() => {
    window.localStorage.setItem(`cypressbound-shelf-${storeId}`, shelf);
    setBayCount(0);
  }, [shelf, storeId]);

  useEffect(() => {
    if (!rapid) return;
    const lock = () => {
      const active = document.activeElement;
      if (active && (active.tagName === "TEXTAREA" || active.tagName === "SELECT" || (active.tagName === "INPUT" && active !== inputRef.current))) return;
      inputRef.current?.focus({ preventScroll: true });
    };
    lock();
    const timer = window.setInterval(lock, 800);
    return () => window.clearInterval(timer);
  }, [rapid]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const textField = Boolean(target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.tagName === "SELECT"));
      const flushed = dispatcher.current.onHidKey({ key: event.key, timeStamp: event.timeStamp }, textField);
      if (flushed) {
        event.preventDefault();
        void queueScan(flushed, "hid_wedge");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queueScan]);

  useEffect(() => {
    setInstalled(isStandaloneDisplay());
    setOfflineReady(Boolean(navigator.serviceWorker?.controller) || "serviceWorker" in navigator);
    const onInstall = (event: Event) => {
      event.preventDefault();
      installEvent.current = event as Event & { prompt: () => Promise<void> };
      setInstallReady(true);
    };
    const onInstalled = () => { setInstalled(true); setInstallReady(false); };
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("appinstalled", onInstalled);
    void navigator.serviceWorker?.ready.then(() => setOfflineReady(true)).catch(() => undefined);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function applyWakeLock() {
      if (!wakeWanted) {
        await wakeLockRef.current?.release().catch(() => undefined);
        wakeLockRef.current = null;
        if (!cancelled) setWakeActive(false);
        return;
      }
      if (!wakeLockSupported()) {
        if (!cancelled) {
          setWakeActive(false);
          setWakeNote("This browser cannot keep the screen awake. Leave the device unlocked while you scan.");
        }
        return;
      }
      try {
        const lock = await (navigator as Navigator & { wakeLock: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock.request("screen");
        if (cancelled) {
          await lock.release().catch(() => undefined);
          return;
        }
        wakeLockRef.current = lock;
        setWakeActive(true);
        setWakeNote("Screen stays awake while this floor scanner is open.");
      } catch {
        if (!cancelled) {
          setWakeActive(false);
          setWakeNote("Wake lock was blocked. Keep the screen on manually while you scan.");
        }
      }
    }
    void applyWakeLock();
    const onVisible = () => { if (document.visibilityState === "visible" && wakeWanted) void applyWakeLock(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void wakeLockRef.current?.release().catch(() => undefined);
      wakeLockRef.current = null;
    };
  }, [wakeWanted]);

  const queueScanRef = useRef(queueScan);
  const continuousRef = useRef(continuous);
  queueScanRef.current = queueScan;
  continuousRef.current = continuous;

  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;
    setCameraError("");
    dispatcher.current.resetCameraHold();
    void createCameraScannerAdapter().then(async (adapter) => {
      if (cancelled) {
        await adapter.stop();
        return;
      }
      adapterRef.current = adapter;
      const started = await adapter.start(cameraHost.current, (event) => {
        void queueScanRef.current(event.raw_barcode, "camera");
        if (!continuousRef.current) {
          void adapter.stop();
          setCameraOpen(false);
        }
      }, (error) => {
        if (!cancelled) setCameraError(error.message.replace(/\.+$/, ""));
      }, () => dispatcher.current.cameraMiss(Date.now()));
      if (cancelled) {
        await adapter.stop();
        return;
      }
      if (started) {
        setCameraError("");
        setTorchAvailable(adapter.getCapabilities().torch);
      }
    });
    return () => {
      cancelled = true;
      void adapterRef.current?.stop();
      adapterRef.current = null;
    };
  }, [cameraOpen]);

  const pending = pendingCount(rows);
  const codes = [...FLOOR_SECTIONS.flatMap(([section]) => shelfCodesForSection(section)), ...HOLD_BINS];

  async function saveVintage() {
    if (vintageTab === "isbn") {
      const normalized = normalizeFloorScan(vintage.isbn);
      if (normalized.rejected || !normalized.normalized_isbn13) {
        onError("Enter a valid ISBN-10 or ISBN-13.");
        return;
      }
      await queueScan(normalized.normalized_isbn13, "manual");
      setVintageOpen(false);
      return;
    }
    if (!vintage.title.trim() || !vintage.author.trim()) {
      onError("Title and author are required for a book with no barcode.");
      return;
    }
    try {
      const response = await csrfFetch(`/api/catalog?${storeQuery}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          item_type: "book_used",
          title: vintage.title.trim(),
          author: vintage.author.trim(),
          publication_year: vintage.year ? Number(vintage.year) : null,
          binding: vintage.binding || null,
          condition_grade: "VG",
          shelf_section: shelf.split("-")[0],
          shelf_bin: vintage.hold ? "ONL-HOLD-01" : shelf,
          qty_on_hand: 1,
          retail_price_cents: Number(vintage.price),
          metadata_source: "manual",
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save the vintage book.");
      await queueScan("UNBARCODED", "manual");
      setVintage({ title: "", author: "", price: "500", year: "", binding: "", hold: false, isbn: "" });
      onSynced();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not save the vintage book.");
    }
  }

  return (
    <section className="card floor-scan">
      <h2>Scan the floor</h2>
      <p className="muted">USB barcode scanner mode stays locked on the barcode field for USB and Bluetooth scanners. ISBN-10, ISBN-13, UPC, and quick-key items (coffee & snacks) are accepted. Enter ends each scan.</p>
      <div className="pwa-status">
        <span className="pwa-badge">{offlineReady ? "Offline-ready PWA" : "Preparing offline shell"}</span>
        <span className={`pwa-badge ${online && pending === 0 ? "" : "held"}`}>
          {online && pending === 0 ? "Queue clear" : `${pending} queued`}
        </span>
        <span className="pwa-badge held">Native iOS/Android store builds held · install free with Add to Home Screen</span>
        {installed ? <span className="pwa-badge">Installed on this device</span> : null}
        {installReady ? (
          <button className="btn" type="button" onClick={() => { void installEvent.current?.prompt(); }}>Install CypressBound</button>
        ) : null}
        <button className={wakeWanted ? "btn primary" : "btn"} type="button" onClick={() => setWakeWanted((value) => !value)}>
          {wakeWanted ? (wakeActive ? "Wake lock on" : "Wake lock requested") : "Keep screen awake"}
        </button>
      </div>
      {wakeNote ? <p className="muted">{wakeNote}</p> : <p className="muted">Screen Wake Lock keeps the scanner visible during a long floor count. If the browser blocks it, the scanner still works.</p>}
      {waiting > 0 ? (
        <div className="scan-sync-wait" role="status">
          <span className="pwa-badge held">{scanQueueLabel(waiting)}</span>
          <button className="btn" type="button" onClick={() => { void syncNow().then(() => flushWaitingScans()); }}>Retry sync</button>
        </div>
      ) : null}
      <div className="floor-pills">
        <button className="btn bay-pill" type="button" onClick={() => setPickerOpen((value) => !value)}>Bay: {shelf}</button>
        <button className={`btn queue-pill ${pending || !online ? "amber" : "ready"}`} type="button" onClick={() => setQueueOpen(true)}>
          {online && pending === 0 ? "Online · Synced" : `${online ? "Online" : "Offline"} · ${pending} queued`}
        </button>
        <button className="btn" type="button" onClick={() => setMuted((value) => !value)}>{muted ? "Unmute" : "Mute"}</button>
        <button className={rapid ? "btn primary" : "btn"} type="button" onClick={() => { setRapid((value) => !value); inputRef.current?.focus({ preventScroll: true }); }}>{rapid ? "USB barcode scanner mode" : "Turn on USB barcode scanner mode"}</button>
      </div>
      <p className="muted">Bay Count ({shelf}): {bayCount} scanned. Pending Sync: {pending}.</p>
      {pickerOpen ? (
        <div className="sheet">
          <div className="toolbar">
            <button className="btn" type="button" onClick={() => setShelf(nextShelfCode(shelf))}>Next Tier →</button>
            <span className="pill">{bayCount} scanned in {shelf}</span>
          </div>
          <div className="code-grid">
            {codes.map((value) => (
              <button key={value} className={value === shelf ? "btn primary" : "btn"} type="button" onClick={() => { setShelf(value); setPickerOpen(false); }}>{value}</button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="toolbar">
        <button className={mode === "bay" ? "btn primary" : "btn"} type="button" onClick={() => { setMode("bay"); inputRef.current?.focus({ preventScroll: true }); }}>Add to Bay</button>
        <button className={mode === "lookup" ? "btn primary" : "btn"} type="button" onClick={() => { setMode("lookup"); inputRef.current?.focus({ preventScroll: true }); }}>Look Up</button>
      </div>
      <form className="scanrow" onSubmit={(event) => { event.preventDefault(); void queueScan(code, "manual"); setCode(""); inputRef.current?.focus({ preventScroll: true }); }}>
        <input ref={inputRef} className={rapid ? "rapid-scan-input" : undefined} value={code} onChange={(event) => setCode(event.target.value)} placeholder="Scan or type ISBN, UPC, PLU, or SKU" inputMode="numeric" autoFocus />
        <button className="btn primary scan-submit" type="submit" disabled={mode === "lookup" && lookupBusy}>
          {mode === "lookup" ? (lookupBusy ? "Looking up…" : "Look Up") : "Add"}
        </button>
        <button className="btn primary camera-toggle" type="button" onClick={() => { setCameraError(""); setCameraOpen((value) => !value); }}>{cameraOpen ? "Close camera" : "Camera Scan"}</button>
      </form>
      {mode === "lookup" && lookupBusy ? <p className="lookup-status" role="status">Looking up that code…</p> : null}
      {mode === "lookup" && lookupNote ? <p className="banner lookup-status" role="status">{lookupNote}</p> : null}
      <button className="btn" type="button" onClick={() => setVintageOpen(true)}>No Barcode / Vintage</button>
      {cameraError ? <p className="banner">{cameraError.replace(/\.+$/, "")}. Type the ISBN or use a USB scanner.</p> : null}
      {cameraOpen ? (
        <div className="camera viewfinder">
          <div ref={cameraHost} />
          <div className="reticle" aria-hidden="true" />
          <p className="hint">Hold 5–8 in away · tilt glossy covers ~15° · cover 5-digit price add-on</p>
          <div className="toolbar">
            {torchAvailable ? <button className="btn" type="button" onClick={() => { const next = !torch; setTorch(next); void adapterRef.current?.setTorch(next); }}>Torch</button> : null}
            <button className="btn" type="button" onClick={() => setContinuous((value) => !value)}>{continuous ? "Continuous" : "Single"}</button>
            <button className="btn" type="button" onClick={() => setCameraOpen(false)}>Close</button>
          </div>
        </div>
      ) : null}
      {duplicateNote ? <p className="banner" role="status">{duplicateNote}</p> : null}
      {toast ? (
        <div className="scan-toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          <button className="btn" type="button" onClick={() => { void removePendingScan(toast.key).then(() => refreshQueue()); setToast(null); }}>Undo</button>
        </div>
      ) : null}
      {queueOpen ? (
        <div className="drawer-backdrop" onClick={() => setQueueOpen(false)}>
          <aside className="drawer" onClick={(event) => event.stopPropagation()}>
            <div className="toolbar">
              <strong>Offline queue</strong>
              <button className="btn" type="button" onClick={() => setQueueOpen(false)}>Close</button>
            </div>
            <p className="banner">Keep this normal browser tab open and do not clear browser data until queued count reaches 0.</p>
            <button className="btn primary" type="button" disabled={!online} onClick={() => void syncNow()}>Sync Now</button>
            {rows.map((row) => (
              <div key={row.idempotency_key} className="card" style={{ marginTop: 8 }}>
                <strong>{row.raw_barcode}</strong>
                <div className="muted">{row.shelf_code} · {row.scanned_by} · {row.sync_status} · {row.scanned_at}</div>
                <button className="btn" type="button" onClick={() => void updatePendingScan({ ...row, shelf_code: shelf }).then(() => refreshQueue())}>Change Bay</button>
                <button className="btn" type="button" onClick={() => void removePendingScan(row.idempotency_key).then(() => refreshQueue())}>Remove</button>
              </div>
            ))}
          </aside>
        </div>
      ) : null}
      {vintageOpen ? (
        <div className="drawer-backdrop" onClick={() => setVintageOpen(false)}>
          <aside className="drawer" role="dialog" aria-label="No Barcode / Vintage" onClick={(event) => event.stopPropagation()}>
            <div className="toolbar">
              <button className={vintageTab === "manual" ? "btn primary" : "btn"} type="button" onClick={() => setVintageTab("manual")}>No Barcode / Vintage</button>
              <button className={vintageTab === "isbn" ? "btn primary" : "btn"} type="button" onClick={() => setVintageTab("isbn")}>Damaged Barcode (Type ISBN)</button>
              <button className="btn" type="button" onClick={() => setVintageOpen(false)}>Close</button>
            </div>
            {vintageTab === "manual" ? (
              <div className="fields">
                <label className="field span">Title<input value={vintage.title} onChange={(event) => setVintage({ ...vintage, title: event.target.value })} /></label>
                <label className="field span">Author<input value={vintage.author} onChange={(event) => setVintage({ ...vintage, author: event.target.value })} /></label>
                <div className="toolbar">
                  {[["100", "Red $1"], ["300", "Blue $3"], ["500", "Green $5"], ["700", "Yellow $7"], ["1000", "Pink $10"], ["1200", "Special >$10"]].map(([price, label]) => (
                    <button key={price} className={vintage.price === price ? "btn primary" : "btn"} type="button" onClick={() => setVintage({ ...vintage, price })}>{label}</button>
                  ))}
                </div>
                <label className="field">Year<input value={vintage.year} onChange={(event) => setVintage({ ...vintage, year: event.target.value })} /></label>
                <label className="field">Binding<input value={vintage.binding} onChange={(event) => setVintage({ ...vintage, binding: event.target.value })} /></label>
                <label className="field span"><input type="checkbox" checked={vintage.hold} onChange={(event) => setVintage({ ...vintage, hold: event.target.checked })} /> Stage in ONL-HOLD-01 (High Value / Owner Review)</label>
              </div>
            ) : (
              <label className="field">ISBN<input inputMode="numeric" value={vintage.isbn} onChange={(event) => setVintage({ ...vintage, isbn: event.target.value })} /></label>
            )}
            <button className="btn primary" type="button" onClick={() => void saveVintage()}>Save & Next Book</button>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
