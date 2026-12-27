// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import sharp from "sharp";
import { sniffImage } from "./avatar";

export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export const RECORD_TYPES = ["onboarding", "hr_document", "note", "certification", "emergency_contact", "review"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export function isRecordType(value: string): value is RecordType {
  return (RECORD_TYPES as readonly string[]).includes(value);
}

export async function prepareEmployeePhoto(bytes: Buffer): Promise<{ mime: "image/jpeg" | "image/png" | "image/webp"; data: Buffer }> {
  if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES) throw new Error("Photo must be 2 MB or smaller.");
  const kind = sniffImage(bytes);
  if (!kind) throw new Error("Use a JPEG, PNG, or WebP photo. SVG and HTML files are rejected.");
  const data = await sharp(bytes, { failOn: "truncated" })
    .rotate()
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .toFormat(kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpeg")
    .toBuffer();
  return { mime: kind, data };
}

export function sniffDocument(bytes: Buffer, declared: string): "application/pdf" | "image/png" | "image/jpeg" | "image/webp" | "text/plain" | null {
  if (bytes.length >= 4 && bytes.toString("ascii", 0, 4) === "%PDF") return "application/pdf";
  const image = sniffImage(bytes);
  if (image) return image;
  const mime = declared.trim().toLowerCase();
  if (mime === "text/plain" || mime === "text/plain; charset=utf-8") {
    if (bytes.includes(0)) return null;
    const text = bytes.toString("utf8");
    if (text.includes("\uFFFD")) return null;
    return "text/plain";
  }
  return null;
}

export function safeDownloadName(name: string | null | undefined, mime: string): string {
  const fallback = mime === "application/pdf" ? "record.pdf" : mime === "text/plain" ? "record.txt" : "record.bin";
  const cleaned = (name ?? "").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
  return cleaned || fallback;
}

export function asBuffer(value: unknown): Buffer | null {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
