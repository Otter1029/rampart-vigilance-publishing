// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { sqlOne } from "./db";

const HOSTNAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function safeHostname(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/\.$/, "");
  if (!HOSTNAME.test(host) || host.length > 253) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  return host;
}

export function verificationToken(): string {
  return `cypressbound-verify=${randomBytes(16).toString("hex")}`;
}

export function txtRecordsContain(records: string[][], token: string): boolean {
  return records.some((row) => row.join("").includes(token));
}

export async function lookupVerificationTxt(hostname: string): Promise<string[][]> {
  try {
    return await resolveTxt(hostname);
  } catch {
    return [];
  }
}

export async function storeSlugFromHost(hostHeader: string | null): Promise<string | null> {
  const host = safeHostname((hostHeader ?? "").split(":")[0] ?? "");
  if (!host) return null;
  const row = await sqlOne<{ slug: string }>(
    `select s.slug
       from store_custom_domains d
       join stores s on s.id = d.store_id
      where d.hostname = $1 and d.status in ('VERIFIED', 'ACTIVE')
      limit 1`,
    [host],
  );
  return row?.slug ?? null;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
