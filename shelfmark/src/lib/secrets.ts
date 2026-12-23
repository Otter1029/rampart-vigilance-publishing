// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";

function secretsKeyMaterial(raw: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const buf = Buffer.from(raw, "base64");
  if (buf.length === 32) return buf;
  return createHash("sha256").update(raw).digest();
}

function secretsKey(): Buffer | null {
  const raw = process.env.CYPRESSBOUND_SECRETS_KEY?.trim() ?? "";
  if (!raw) return null;
  return secretsKeyMaterial(raw);
}

const ephemeralSigningKeys = globalThis as unknown as { cypressSigningKeys?: Record<string, string> };

export function deriveSigningKey(context: string, env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.CYPRESSBOUND_SECRETS_KEY?.trim() ?? "";
  if (raw) {
    return Buffer.from(hkdfSync("sha256", secretsKeyMaterial(raw), Buffer.alloc(0), context, 32)).toString("hex");
  }
  if (env.NODE_ENV === "production") {
    throw new Error("CYPRESSBOUND_SECRETS_KEY is required in production.");
  }
  ephemeralSigningKeys.cypressSigningKeys ??= {};
  ephemeralSigningKeys.cypressSigningKeys[context] ??= randomBytes(32).toString("hex");
  return ephemeralSigningKeys.cypressSigningKeys[context];
}

export function encryptSecret(plain: string): string {
  if (!plain) return plain;
  const key = secretsKey();
  if (!key) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CYPRESSBOUND_SECRETS_KEY is required to store secrets in production.");
    }
    return plain;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith(PREFIX)) return value;
  const key = secretsKey();
  if (!key) return null;
  const parts = value.slice(PREFIX.length).split(".");
  if (parts.length !== 3) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[0], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[1], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
