// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export type ScanSource = "camera" | "hid_wedge" | "manual";

export interface RawScanEvent {
  raw_barcode: string;
  source: ScanSource;
  captured_at: string;
}

export interface ScannerCapabilities {
  torch: boolean;
  continuousFocus: boolean;
  nativeOverlay: boolean;
}

export interface ScannerAdapter {
  readonly id: "web-barcode-detector" | "web-zxing" | "capacitor-mlkit";
  isSupported(): Promise<boolean>;
  getCapabilities(): ScannerCapabilities;
  start(container: HTMLElement | null, onScan: (event: RawScanEvent) => void, onError: (err: Error) => void, onMiss?: () => void): Promise<void>;
  stop(): Promise<void>;
  setTorch(enabled: boolean): Promise<void>;
}

type Detector = {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
};

type DetectorCtor = {
  new (opts: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
};

function cameraVideo(container: HTMLElement | null): HTMLVideoElement {
  const existing = container?.querySelector("video");
  if (existing) return existing;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  container?.appendChild(video);
  return video;
}

async function openCamera(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  const track = stream.getVideoTracks()[0];
  const capabilities = track?.getCapabilities?.() as { focusMode?: string[] } | undefined;
  if (track && capabilities?.focusMode?.includes("continuous")) {
    await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
  }
  return stream;
}

class WebBarcodeDetectorAdapter implements ScannerAdapter {
  readonly id = "web-barcode-detector" as const;
  private stream: MediaStream | null = null;
  private timer: number | null = null;
  private stopped = true;

  async isSupported(): Promise<boolean> {
    const ctor = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!ctor) return false;
    const formats = ctor.getSupportedFormats ? await ctor.getSupportedFormats() : ["ean_13", "upc_a", "ean_8", "code_128"];
    return ["ean_13", "upc_a"].every((format) => formats.includes(format));
  }

  getCapabilities(): ScannerCapabilities {
    const track = this.stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as { torch?: boolean; focusMode?: string[] } | undefined;
    return { torch: Boolean(caps?.torch), continuousFocus: Boolean(caps?.focusMode?.includes("continuous")), nativeOverlay: false };
  }

  async start(container: HTMLElement | null, onScan: (event: RawScanEvent) => void, onError: (err: Error) => void, onMiss?: () => void): Promise<void> {
    this.stopped = false;
    try {
      this.stream = await openCamera();
      const video = cameraVideo(container);
      video.srcObject = this.stream;
      await video.play();
      const ctor = (globalThis as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
      const detector = new ctor({ formats: ["ean_13", "ean_8", "upc_a", "code_128"] });
      const tick = async () => {
        if (this.stopped) return;
        try {
          const codes = await detector.detect(video);
          const value = codes[0]?.rawValue;
          if (value) onScan({ raw_barcode: value, source: "camera", captured_at: new Date().toISOString() });
          else onMiss?.();
        } catch (error) {
          onError(error instanceof Error ? error : new Error("Camera scan failed."));
        }
        this.timer = window.setTimeout(() => { void tick(); }, 60);
      };
      void tick();
    } catch (error) {
      onError(error instanceof Error ? error : new Error("Camera access was blocked."));
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) window.clearTimeout(this.timer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  async setTorch(enabled: boolean): Promise<void> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    await track.applyConstraints({ advanced: [{ torch: enabled } as MediaTrackConstraintSet] });
  }
}

class WebZxingFallbackAdapter implements ScannerAdapter {
  readonly id = "web-zxing" as const;
  private stopReader: (() => void) | null = null;
  private stream: MediaStream | null = null;

  async isSupported(): Promise<boolean> {
    return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
  }

  getCapabilities(): ScannerCapabilities {
    return { torch: false, continuousFocus: false, nativeOverlay: false };
  }

  async start(container: HTMLElement | null, onScan: (event: RawScanEvent) => void, onError: (err: Error) => void, onMiss?: () => void): Promise<void> {
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const video = cameraVideo(container);
      this.stream = await openCamera();
      video.srcObject = this.stream;
      await video.play();
      const reader = new BrowserMultiFormatReader();
      const controls = await reader.decodeFromVideoElement(video, (result) => {
        if (result) onScan({ raw_barcode: result.getText(), source: "camera", captured_at: new Date().toISOString() });
        else onMiss?.();
      });
      this.stopReader = () => controls.stop();
    } catch (error) {
      onError(error instanceof Error ? error : new Error("Camera fallback could not start."));
    }
  }

  async stop(): Promise<void> {
    this.stopReader?.();
    this.stopReader = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  async setTorch(): Promise<void> {
    return;
  }
}

class CapacitorMlKitAdapter implements ScannerAdapter {
  readonly id = "capacitor-mlkit" as const;
  async isSupported(): Promise<boolean> {
    const capacitor = (globalThis as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    return capacitor?.isNativePlatform?.() === true;
  }
  getCapabilities(): ScannerCapabilities {
    return { torch: true, continuousFocus: true, nativeOverlay: true };
  }
  async start(): Promise<void> {
    throw new Error("Native barcode scanning is reserved for a later wrapper. Use the web camera.");
  }
  async stop(): Promise<void> {
    return;
  }
  async setTorch(): Promise<void> {
    return;
  }
}

export async function createCameraScannerAdapter(): Promise<ScannerAdapter> {
  const native = new CapacitorMlKitAdapter();
  if (await native.isSupported()) return native;
  const detector = new WebBarcodeDetectorAdapter();
  if (await detector.isSupported()) return detector;
  return new WebZxingFallbackAdapter();
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
