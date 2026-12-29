// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> };
type ScanControls = { stop: () => void };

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
  const videoRef = useRef<HTMLVideoElement>(null);
  const keepOpenRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState("");
  const [active, setActive] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  const [scanned, setScanned] = useState("");

  keepOpenRef.current = keepOpen;
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let stopped = false;
    let controls: ScanControls | null = null;
    const video = videoRef.current;

    function accept(value: string): boolean {
      const now = Date.now();
      if (keepOpenRef.current && !shouldAcceptCameraScan(lastScanRef.current, value, now)) return false;
      lastScanRef.current = { code: value, at: now };
      onCodeRef.current(value);
      setScanned(value);
      if (!keepOpenRef.current) {
        controls?.stop();
        setActive(false);
      }
      return true;
    }

    async function start() {
      let local: MediaStream | null = null;
      try {
        local = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video) {
          local.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = local;
        video.srcObject = stream;
        await video.play();
        if (stopped) return;
        setError("");
        const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }).BarcodeDetector;
        if (DetectorCtor) {
          const detector = new DetectorCtor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
          const tick = async () => {
            if (stopped || !video) return;
            try {
              const codes = await detector.detect(video);
              const value = codes[0]?.rawValue;
              if (value && accept(value) && !keepOpenRef.current) return;
            } catch {
              /* keep scanning */
            }
            timer = window.setTimeout(tick, 250);
          };
          void tick();
          return;
        }
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (stopped) return;
        const reader = new BrowserMultiFormatReader();
        controls = await reader.decodeFromVideoElement(video, (result) => {
          if (!result || stopped) return;
          accept(result.getText());
        });
        if (stopped) {
          controls.stop();
          controls = null;
          return;
        }
        stream = null;
      } catch {
        local?.getTracks().forEach((track) => track.stop());
        if (stopped) return;
        setError("Camera access was blocked or is unavailable. Use a USB scanner or type the ISBN.");
        setActive(false);
      }
    }

    void start();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      controls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [active]);

  return (
    <div>
      <div className="camera-scan-controls">
        <button className="btn" type="button" onClick={() => { setError(""); setScanned(""); setActive((value) => !value); }}>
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
      {error ? <p className="muted">{error}</p> : null}
      {scanned ? <p className="muted" role="status">Scanned {scanned}</p> : null}
      {active ? (
        <div className="camera">
          <video ref={videoRef} muted playsInline />
        </div>
      ) : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
