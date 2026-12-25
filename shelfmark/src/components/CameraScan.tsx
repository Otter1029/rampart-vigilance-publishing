// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> };

export function CameraScan({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let stopped = false;
    const video = videoRef.current;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }).BarcodeDetector;
        if (DetectorCtor) {
          const detector = new DetectorCtor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
          const tick = async () => {
            if (stopped || !video) return;
            try {
              const codes = await detector.detect(video);
              const value = codes[0]?.rawValue;
              if (value) {
                onCode(value);
                setActive(false);
                return;
              }
            } catch {
              /* keep scanning */
            }
            timer = window.setTimeout(tick, 250);
          };
          void tick();
          return;
        }
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoElement(video, (result) => {
          if (result) {
            onCode(result.getText());
            controls.stop();
            setActive(false);
          }
        });
        stream = null;
        return () => controls.stop();
      } catch {
        setError("Camera access was blocked or is unavailable. Use a USB scanner or type the ISBN.");
        setActive(false);
      }
    }

    const cleanupPromise = start();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void cleanupPromise;
    };
  }, [active, onCode]);

  return (
    <div>
      <button className="btn" type="button" onClick={() => { setError(""); setActive((value) => !value); }}>
        {active ? "Stop camera" : "Camera scan"}
      </button>
      {error ? <p className="muted">{error}</p> : null}
      {active ? (
        <div className="camera">
          <video ref={videoRef} muted playsInline />
        </div>
      ) : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
