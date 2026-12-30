// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { describe, expect, it } from "vitest";
import {
  bookDecodeHints,
  cameraConstraintAttempts,
  cameraFailureMessage,
  decodeBarcodeFromImageData,
  focusAndZoomConstraints,
  preferRearCamera,
  prepareCameraVideo,
  videoHasFrame,
} from "../src/lib/device-adapters/scanner";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

const ISBN = "9780735211292";

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function ean13Modules(code: string): string {
  const digits = code.split("").map(Number);
  const parity = PARITY[digits[0]];
  let bits = "101";
  for (let i = 1; i <= 6; i += 1) bits += (parity[i - 1] === "L" ? L : G)[digits[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i += 1) bits += R[digits[i]];
  return `${bits}101`;
}

export function ean13Image(code: string, scale = 3, height = 80): { data: Uint8ClampedArray; width: number; height: number } {
  const bits = ean13Modules(code);
  const quiet = 10;
  const width = (bits.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const moduleIndex = Math.floor(x / scale) - quiet;
      const black = moduleIndex >= 0 && moduleIndex < bits.length && bits[moduleIndex] === "1";
      const offset = (y * width + x) * 4;
      const value = black ? 0 : 255;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}

describe("iPhone camera scanner", () => {
  it("asks ZXing only for book barcode formats and TRY_HARDER", () => {
    const hints = bookDecodeHints();
    expect(hints.get(DecodeHintType.TRY_HARDER)).toBe(true);
    expect(hints.get(DecodeHintType.POSSIBLE_FORMATS)).toEqual([
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
    ]);
  });

  it("sets muted, playsinline, and autoplay on the video element", () => {
    const video = {
      muted: false,
      defaultMuted: false,
      playsInline: false,
      autoplay: false,
      attrs: {} as Record<string, string>,
      setAttribute(name: string, value: string) { this.attrs[name] = value; },
    };
    prepareCameraVideo(video as unknown as HTMLVideoElement);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.autoplay).toBe(true);
    expect(video.attrs.playsinline).toBe("true");
    expect(video.attrs["webkit-playsinline"]).toBe("true");
    expect(video.attrs.autoplay).toBe("true");
  });

  it("treats a preview with no frame size as black", () => {
    expect(videoHasFrame({ readyState: 0, videoWidth: 0 })).toBe(false);
    expect(videoHasFrame({ readyState: 2, videoWidth: 0 })).toBe(false);
    expect(videoHasFrame({ readyState: 2, videoWidth: 1280 })).toBe(true);
  });

  it("includes the real camera error name and the iPhone permission steps", () => {
    const denied = new Error("Permission denied");
    denied.name = "NotAllowedError";
    expect(cameraFailureMessage(denied)).toContain("NotAllowedError");
    expect(cameraFailureMessage(denied)).toContain("Settings, tap Safari, tap Camera");
    const missing = new Error("Requested device not found");
    missing.name = "NotFoundError";
    expect(cameraFailureMessage(missing)).toContain("NotFoundError");
    expect(cameraFailureMessage(missing)).toContain("Scan from photo");
  });

  it("prefers a rear camera that is not the ultra-wide lens", () => {
    const chosen = preferRearCamera([
      { deviceId: "front", label: "Front Camera", kind: "videoinput" },
      { deviceId: "ultra", label: "Back Ultra Wide Camera", kind: "videoinput" },
      { deviceId: "wide", label: "Back Camera", kind: "videoinput" },
    ]);
    expect(chosen?.deviceId).toBe("wide");
  });

  it("requests 1920x1080 and applies continuous focus with about 2x zoom", () => {
    expect(cameraConstraintAttempts()[0]).toEqual({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    expect(focusAndZoomConstraints({ focusMode: ["continuous"], zoom: { min: 1, max: 5 } })).toEqual([
      { focusMode: "continuous" },
      { zoom: 2 },
    ]);
  });

  it("decodes the EAN-13 book barcode 9780735211292 from a still image", () => {
    const image = ean13Image(ISBN);
    expect(decodeBarcodeFromImageData(image.data, image.width, image.height)).toBe(ISBN);
  });
});
