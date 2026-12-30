// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CAMERA_NO_READ_MS,
  cameraFailureMessage,
  createCameraScannerAdapter,
  decodeBarcodeFromBlob,
  preferRearCamera,
  type ScannerAdapter,
} from "@/lib/device-adapters/scanner";

type CameraChoice = { deviceId: string; label: string };

export function BookCameraScanner({
  onCode,
  extraControls,
}: {
  onCode: (code: string) => void;
  extraControls?: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const adapterRef = useRef<ScannerAdapter | null>(null);
  const onCodeRef = useRef(onCode);
  const readRef = useRef(false);
  const [status, setStatus] = useState("Requesting camera permission…");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [showSwitch, setShowSwitch] = useState(false);
  const [cameras, setCameras] = useState<CameraChoice[]>([]);
  const [photoNote, setPhotoNote] = useState("");
  onCodeRef.current = onCode;

  useEffect(() => {
    let cancelled = false;
    let noReadTimer: number | null = null;
    readRef.current = false;
    setError("");
    setPhotoNote("");
    setRunning(false);
    setShowSwitch(false);
    setStatus("Requesting camera permission…");

    void createCameraScannerAdapter().then(async (adapter) => {
      if (cancelled) {
        await adapter.stop();
        return;
      }
      adapterRef.current = adapter;
      const started = await adapter.start(hostRef.current, (event) => {
        readRef.current = true;
        setStatus("Barcode read.");
        onCodeRef.current(event.raw_barcode);
      }, (scanError) => {
        if (!cancelled) {
          setRunning(false);
          setError(scanError.message);
          setStatus("");
        }
      });
      if (cancelled) {
        await adapter.stop();
        return;
      }
      if (!started) return;
      setRunning(true);
      setStatus("Camera running. Fit the barcode inside the box.");
      const devices = adapter.listCameras ? await adapter.listCameras() : [];
      if (!cancelled) {
        setCameras(devices.map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Camera ${index + 1}`,
        })));
      }
      noReadTimer = window.setTimeout(() => {
        if (cancelled || readRef.current) return;
        setShowSwitch(true);
        setStatus("Can't read the barcode. Hold steady about 6 inches away, or type the ISBN.");
      }, CAMERA_NO_READ_MS);
    });

    return () => {
      cancelled = true;
      if (noReadTimer) window.clearTimeout(noReadTimer);
      void adapterRef.current?.stop();
      adapterRef.current = null;
    };
  }, []);

  async function switchTo(deviceId: string) {
    const adapter = adapterRef.current;
    if (!adapter?.switchCamera) return;
    readRef.current = false;
    setError("");
    setStatus("Switching camera…");
    const started = await adapter.switchCamera(deviceId);
    if (started) {
      setRunning(true);
      setStatus("Camera running. Fit the barcode inside the box.");
    }
  }

  async function scanPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoNote("Reading the photo…");
    try {
      const code = await decodeBarcodeFromBlob(file);
      if (!code) {
        setPhotoNote("No barcode was found in that photo. Try again with the barcode filling the picture, or type the ISBN.");
        return;
      }
      setPhotoNote(`Read ${code} from the photo.`);
      onCodeRef.current(code);
    } catch (scanError) {
      setPhotoNote(cameraFailureMessage(scanError));
    }
  }

  const preferred = preferRearCamera(cameras.map((camera) => ({ ...camera, kind: "videoinput" })));

  return (
    <div className="camera viewfinder book-camera">
      <div ref={hostRef} className="camera-video-host" />
      <div className="reticle" aria-hidden="true" />
      {status ? <p className="hint" role="status">{status}</p> : null}
      {error ? <p className="banner" role="alert">{error}</p> : null}
      {running ? <p className="hint">Hold 5–8 in away · tilt glossy covers ~15° · cover 5-digit price add-on</p> : null}
      <div className="toolbar">
        {extraControls}
        {showSwitch && cameras.length > 1 ? (
          <label className="camera-switch">
            Switch camera
            <select
              aria-label="Switch camera"
              defaultValue={preferred?.deviceId ?? cameras[0]?.deviceId}
              onChange={(event) => { void switchTo(event.target.value); }}
            >
              {cameras.map((camera) => (
                <option key={camera.deviceId} value={camera.deviceId}>{camera.label}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="btn photo-scan">
          Scan from photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void scanPhoto(file);
            }}
          />
        </label>
      </div>
      {photoNote ? <p className="hint" role="status">{photoNote}</p> : null}
    </div>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
