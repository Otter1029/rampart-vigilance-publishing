// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useRef, useState } from "react";
import { BookCameraScanner } from "@/components/BookCameraScanner";

export const CAMERA_SCAN_COOLDOWN_MS = 1500;

export function shouldAcceptCameraScan(
  previous: { code: string; at: number } | null,
  code: string,
  now: number,
  cooldownMs = CAMERA_SCAN_COOLDOWN_MS,
): boolean {
  if (!code) return false;
  if (!previous) return true;
  if (previous.code !== code) return true;
  return now - previous.at >= cooldownMs;
}

export function CameraScan({ onCode }: { onCode: (code: string) => void }) {
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const [active, setActive] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const [scanned, setScanned] = useState("");
  const keepOpenRef = useRef(keepOpen);
  keepOpenRef.current = keepOpen;

  function accept(value: string) {
    const now = Date.now();
    if (keepOpenRef.current && !shouldAcceptCameraScan(lastScanRef.current, value, now)) return;
    lastScanRef.current = { code: value, at: now };
    onCode(value);
    setScanned(value);
    if (!keepOpenRef.current) setActive(false);
  }

  return (
    <div className="camera-scan">
      <div className="camera-scan-controls">
        <button className="btn" type="button" onClick={() => { setScanned(""); setActive((value) => !value); }}>
          {active ? "Stop camera" : "Camera scan"}
        </button>
        <label className="camera-keep-open">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(event) => setKeepOpen(event.target.checked)}
          />
          Keep camera open
        </label>
      </div>
      {scanned ? <p className="muted" role="status">Scanned {scanned}</p> : null}
      {active ? <BookCameraScanner onCode={accept} /> : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
