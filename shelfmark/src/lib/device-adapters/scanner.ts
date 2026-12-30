// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from "@zxing/library";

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
  start(container: HTMLElement | null, onScan: (event: RawScanEvent) => void, onError: (err: Error) => void, onMiss?: () => void): Promise<boolean>;
  stop(): Promise<void>;
  setTorch(enabled: boolean): Promise<void>;
  switchCamera?(deviceId: string): Promise<boolean>;
  listCameras?(): Promise<MediaDeviceInfo[]>;
}

export const BLACK_VIDEO_RETRY_MS = 2000;
export const CAMERA_NO_READ_MS = 4000;
export const BOOK_BARCODE_FORMATS = [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E];

export type CameraTrackCaps = {
  focusMode?: string[];
  zoom?: { min?: number; max?: number };
  torch?: boolean;
};

export function bookDecodeHints(): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, BOOK_BARCODE_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return hints;
}

export function prepareCameraVideo(video: HTMLVideoElement): void {
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.setAttribute("autoplay", "true");
}

export function videoHasFrame(video: Pick<HTMLVideoElement, "readyState" | "videoWidth">): boolean {
  return video.readyState >= 2 && video.videoWidth > 0;
}

export function cameraFailureMessage(error: unknown): string {
  const name = error instanceof Error && error.name ? error.name : "Error";
  const detail = error instanceof Error && error.message ? error.message.replace(/\.+$/, "") : "Camera failed";
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return "SecurityError: Camera needs a secure https page. Open the https address and try again.";
  }
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return `${name}: Camera permission was denied. On iPhone, open Settings, tap Safari, tap Camera, choose Allow, then reload this page.`;
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return `${name}: No usable camera was found. Type the ISBN or use Scan from photo.`;
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return `${name}: The camera is already in use or could not start. Close other camera apps, then try again.`;
  }
  if (name === "SecurityError") {
    return "SecurityError: Camera needs a secure https page. Open the https address and try again.";
  }
  return `${name}: ${detail}`;
}

export function isUltraWideLabel(label: string): boolean {
  return /ultra[\s-]?wide|ultrawide/i.test(label);
}

export function isRearCameraLabel(label: string): boolean {
  return /back|rear|environment/i.test(label) && !/front|user|facetime/i.test(label);
}

export function preferRearCamera(devices: Array<Pick<MediaDeviceInfo, "deviceId" | "label" | "kind">>): Pick<MediaDeviceInfo, "deviceId" | "label" | "kind"> | null {
  const inputs = devices.filter((device) => device.kind === "videoinput" || !device.kind);
  const rear = inputs.filter((device) => isRearCameraLabel(device.label) && !isUltraWideLabel(device.label));
  if (rear[0]) return rear[0];
  const labeledRear = inputs.filter((device) => isRearCameraLabel(device.label));
  if (labeledRear[0]) return labeledRear[0];
  return inputs.find((device) => !/front|user|facetime/i.test(device.label)) ?? inputs[0] ?? null;
}

export function cameraConstraintAttempts(deviceId?: string): MediaStreamConstraints[] {
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  if (deviceId) {
    return [
      { audio: false, video: { deviceId: { exact: deviceId }, ...size } },
      { audio: false, video: { deviceId: { exact: deviceId } } },
    ];
  }
  return [
    { audio: false, video: { facingMode: { ideal: "environment" }, ...size } },
    { audio: false, video: { facingMode: { ideal: "environment" } } },
    { audio: false, video: true },
  ];
}

export function focusAndZoomConstraints(caps: CameraTrackCaps | undefined): MediaTrackConstraintSet[] {
  const advanced: MediaTrackConstraintSet[] = [];
  if (caps?.focusMode?.includes("continuous")) {
    advanced.push({ focusMode: "continuous" } as MediaTrackConstraintSet);
  }
  const zoom = caps?.zoom;
  if (zoom && typeof zoom.max === "number" && zoom.max > 1) {
    const min = typeof zoom.min === "number" ? zoom.min : 1;
    const target = Math.min(zoom.max, Math.max(min, 2));
    advanced.push({ zoom: target } as MediaTrackConstraintSet);
  }
  return advanced;
}

export function decodeBarcodeFromImageData(data: Uint8ClampedArray, width: number, height: number): string | null {
  if (width < 8 || height < 8 || data.length < width * height * 4) return null;
  const luminances = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < luminances.length; i += 1, p += 4) {
    luminances[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  const reader = new MultiFormatReader();
  reader.setHints(bookDecodeHints());
  try {
    const result = reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminances, width, height))));
    return result.getText() || null;
  } catch {
    return null;
  }
}

export async function decodeBarcodeFromBlob(blob: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return decodeBarcodeFromImageData(image.data, image.width, image.height);
  } finally {
    bitmap.close();
  }
}

function cameraVideo(container: HTMLElement | null): HTMLVideoElement {
  const existing = container?.querySelector("video");
  const video = existing ?? document.createElement("video");
  prepareCameraVideo(video);
  if (!existing) container?.appendChild(video);
  return video;
}

function releaseStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function waitForFrame(video: HTMLVideoElement, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (videoHasFrame(video)) return true;
    await wait(100);
  }
  return videoHasFrame(video);
}

export async function attachAndPlay(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  prepareCameraVideo(video);
  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "AbortError") throw error;
  }
  if (await waitForFrame(video, BLACK_VIDEO_RETRY_MS)) return;
  video.srcObject = null;
  prepareCameraVideo(video);
  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "AbortError") throw error;
    await video.play();
  }
  if (await waitForFrame(video, BLACK_VIDEO_RETRY_MS)) return;
  const stalled = new Error("Camera preview stayed black.");
  stalled.name = "AbortError";
  throw stalled;
}

async function openCameraStream(deviceId?: string): Promise<MediaStream> {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    const error = new Error("Camera needs a secure https page.");
    error.name = "SecurityError";
    throw error;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    const error = new Error("This browser cannot open a camera.");
    error.name = "NotFoundError";
    throw error;
  }
  let lastError: unknown = null;
  for (const constraints of cameraConstraintAttempts(deviceId)) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
      if (error instanceof Error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError" || error.name === "SecurityError")) {
        throw error;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Camera could not start.");
}

async function tuneTrack(stream: MediaStream): Promise<void> {
  const track = stream.getVideoTracks()[0];
  if (!track?.applyConstraints) return;
  const caps = track.getCapabilities?.() as CameraTrackCaps | undefined;
  for (const constraint of focusAndZoomConstraints(caps)) {
    await track.applyConstraints({ advanced: [constraint] }).catch(() => undefined);
  }
}

export async function listVideoCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === "videoinput");
}

class WebZxingScanner implements ScannerAdapter {
  readonly id = "web-zxing" as const;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private timer: number | null = null;
  private stopped = true;
  private generation = 0;
  private deviceId: string | undefined;
  private onScan: ((event: RawScanEvent) => void) | null = null;
  private onError: ((err: Error) => void) | null = null;
  private onMiss: (() => void) | null = null;
  private container: HTMLElement | null = null;

  async isSupported(): Promise<boolean> {
    return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
  }

  getCapabilities(): ScannerCapabilities {
    const track = this.stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as CameraTrackCaps | undefined;
    return {
      torch: Boolean(caps?.torch),
      continuousFocus: Boolean(caps?.focusMode?.includes("continuous")),
      nativeOverlay: false,
    };
  }

  async listCameras(): Promise<MediaDeviceInfo[]> {
    return listVideoCameras();
  }

  async start(
    container: HTMLElement | null,
    onScan: (event: RawScanEvent) => void,
    onError: (err: Error) => void,
    onMiss?: () => void,
  ): Promise<boolean> {
    this.container = container;
    this.onScan = onScan;
    this.onError = onError;
    this.onMiss = onMiss ?? null;
    return this.open(this.deviceId);
  }

  async switchCamera(deviceId: string): Promise<boolean> {
    this.deviceId = deviceId;
    await this.stopTracks();
    if (!this.onScan || !this.onError) return false;
    return this.open(deviceId);
  }

  private async open(deviceId?: string): Promise<boolean> {
    const generation = ++this.generation;
    this.stopped = false;
    let stream: MediaStream | null = null;
    try {
      const video = cameraVideo(this.container);
      this.video = video;
      stream = await openCameraStream(deviceId);
      if (this.stopped || generation !== this.generation) {
        releaseStream(stream);
        return false;
      }
      this.stream = stream;
      await tuneTrack(stream);
      await attachAndPlay(video, stream);
      if (this.stopped || generation !== this.generation) return false;
      this.startDecodeLoop(generation);
      return true;
    } catch (error) {
      releaseStream(stream);
      if (this.stream === stream) this.stream = null;
      if (this.stopped || generation !== this.generation) return false;
      const failure = error instanceof Error ? error : new Error("Camera could not start.");
      this.onError?.(new Error(cameraFailureMessage(failure)));
      return false;
    }
  }

  private startDecodeLoop(generation: number): void {
    const reader = new MultiFormatReader();
    reader.setHints(bookDecodeHints());
    const tick = () => {
      if (this.stopped || generation !== this.generation || !this.video) return;
      try {
        if (videoHasFrame(this.video)) {
          const canvas = document.createElement("canvas");
          canvas.width = this.video.videoWidth;
          canvas.height = this.video.videoHeight;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context) {
            context.drawImage(this.video, 0, 0, canvas.width, canvas.height);
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            const text = decodeBarcodeFromImageData(image.data, image.width, image.height);
            if (text) {
              this.onScan?.({ raw_barcode: text, source: "camera", captured_at: new Date().toISOString() });
            } else {
              this.onMiss?.();
            }
          }
        } else {
          this.onMiss?.();
        }
      } catch (error) {
        if (!this.stopped && generation === this.generation) {
          this.onError?.(error instanceof Error ? new Error(cameraFailureMessage(error)) : new Error("Error: Camera scan failed."));
        }
      }
      this.timer = window.setTimeout(tick, 120);
    };
    tick();
  }

  private async stopTracks(): Promise<void> {
    this.stopped = true;
    this.generation += 1;
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = null;
    releaseStream(this.stream);
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  async stop(): Promise<void> {
    await this.stopTracks();
  }

  async setTorch(enabled: boolean): Promise<void> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    await track.applyConstraints({ advanced: [{ torch: enabled } as MediaTrackConstraintSet] });
  }
}

export async function createCameraScannerAdapter(): Promise<ScannerAdapter> {
  return new WebZxingScanner();
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
