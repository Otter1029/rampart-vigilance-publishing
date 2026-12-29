// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { normalizeFloorScan, scanDedupeKey, withinCooldown, type FloorScan } from "../floor-scan";
import type { RawScanEvent, ScanSource } from "./scanner";

export type DispatchedScan = FloorScan & { source: ScanSource; captured_at: string };

export class ScanDispatcher {
  private lastKey: string | null = null;
  private lastAt: number | null = null;
  private cameraHoldKey: string | null = null;
  private buffer = "";
  private lastStroke = 0;

  constructor(private readonly cooldownMs = 800) {}

  cameraMiss(): void {
    this.cameraHoldKey = null;
  }

  accept(event: RawScanEvent, now = Date.now()): DispatchedScan | null {
    const scan = normalizeFloorScan(event.raw_barcode);
    const key = scanDedupeKey(scan);
    if (event.source === "camera") {
      if (this.cameraHoldKey === key) return null;
      this.cameraHoldKey = key;
    } else if (this.lastKey === key && withinCooldown(this.lastAt, now, this.cooldownMs)) {
      return null;
    }
    this.lastKey = key;
    this.lastAt = now;
    return { ...scan, source: event.source, captured_at: event.captured_at };
  }

  onHidKey(event: { key: string; timeStamp: number }, targetIsText: boolean): string | null {
    if (targetIsText) return null;
    if (event.key === "Enter" || event.key === "Tab") {
      const value = this.buffer;
      this.buffer = "";
      return value.length >= 4 ? value : null;
    }
    if (event.key.length !== 1) return null;
    if (this.buffer && event.timeStamp - this.lastStroke > 50) this.buffer = "";
    this.buffer += event.key;
    this.lastStroke = event.timeStamp;
    return null;
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
