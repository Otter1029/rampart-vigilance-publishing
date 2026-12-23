// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { sniffImage } from "./avatar";

const MAX_BYTES = 2 * 1024 * 1024;

export function logoRoot(): string {
  return path.join(process.cwd(), ".logo-store");
}

export function safeLogoKey(key: string | null | undefined): string | null {
  if (!key || key.includes("..") || key.includes("/") || key.includes("\\")) return null;
  if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(key)) return null;
  return key;
}

export async function storeLogo(bytes: Buffer): Promise<{ key: string; contentType: "image/png" | "image/webp" | "image/jpeg" }> {
  if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new Error("Logo must be 2 MB or smaller.");
  const kind = sniffImage(bytes);
  if (!kind) throw new Error("Use a JPEG, PNG, or WebP logo. SVG and HTML files are rejected.");
  const encoded = await sharp(bytes, { failOn: "truncated" })
    .rotate()
    .resize(600, 240, { fit: "inside", withoutEnlargement: true })
    .toFormat(kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpeg")
    .toBuffer();
  const key = `${randomUUID()}.${kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpg"}`;
  await mkdir(logoRoot(), { recursive: true });
  await writeFile(path.join(logoRoot(), key), encoded);
  return { key, contentType: kind };
}

export async function removeLogo(key: string | null | undefined): Promise<void> {
  const safe = safeLogoKey(key);
  if (!safe) return;
  await unlink(path.join(logoRoot(), safe)).catch(() => undefined);
}

export const logoImageHeaders = {
  "cache-control": "private, no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
