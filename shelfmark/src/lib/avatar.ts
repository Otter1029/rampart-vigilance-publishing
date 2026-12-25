// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const MAX_BYTES = 2 * 1024 * 1024;

export function avatarRoot(): string {
  return path.join(process.cwd(), ".avatar-store");
}

export function sniffImage(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function storeAvatar(bytes: Buffer): Promise<{ key: string; contentType: string }> {
  if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new Error("Photo must be 2 MB or smaller.");
  const kind = sniffImage(bytes);
  if (!kind) throw new Error("Use a JPEG, PNG, or WebP photo.");
  const encoded = await sharp(bytes, { failOn: "truncated" })
    .rotate()
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .toFormat(kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpeg")
    .toBuffer();
  const key = `${randomUUID()}.${kind === "image/png" ? "png" : kind === "image/webp" ? "webp" : "jpg"}`;
  await mkdir(avatarRoot(), { recursive: true });
  await writeFile(path.join(avatarRoot(), key), encoded);
  return { key, contentType: kind };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
