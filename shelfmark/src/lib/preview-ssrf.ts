// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";

export class PreviewExtractError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const BLOCKED_HOSTS = new Set(["localhost", "localhost.localdomain", "metadata.google.internal"]);

export function bareHostname(hostname: string): string {
  const host = hostname.trim().toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) return host.slice(1, -1);
  return host;
}

function ipv4Parts(ip: string): number[] | null {
  const bits = ip.split(".");
  if (bits.length !== 4) return null;
  const parts = bits.map((bit) => Number(bit));
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts;
}

function blockedIpv4(ip: string): boolean {
  const parts = ipv4Parts(ip);
  if (!parts) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function mappedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  if (!lower.startsWith("::ffff:")) return null;
  const rest = lower.slice("::ffff:".length);
  if (rest.includes(".")) return rest;
  const halves = rest.split(":");
  if (halves.length !== 2) return null;
  const high = Number.parseInt(halves[0] || "", 16);
  const low = Number.parseInt(halves[1] || "", 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return null;
  return `${(high >> 8) & 255}.${high & 255}.${(low >> 8) & 255}.${low & 255}`;
}

export function isBlockedAddress(address: string): boolean {
  const ip = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;
  const mapped = mappedIpv4(ip);
  if (mapped) return blockedIpv4(mapped);
  if (ip.includes(".")) return blockedIpv4(ip);
  if (ip === "::" || ip === "::1") return true;
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (/^fe[89ab]/.test(ip)) return true;
  if (ip.startsWith("ff")) return true;
  return false;
}

export function readPublicHttpUrl(raw: string): URL {
  const value = raw.trim();
  if (!value || value.length > 500) {
    throw new PreviewExtractError("Enter a public website address that starts with http or https.");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PreviewExtractError("Enter a public website address that starts with http or https.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PreviewExtractError("Enter a public website address that starts with http or https.");
  }
  if (url.username || url.password) {
    throw new PreviewExtractError("That website address cannot include a sign-in.");
  }
  const port = url.port;
  if (port && port !== "80" && port !== "443") {
    throw new PreviewExtractError("That website address uses a port that cannot be read.");
  }
  if (url.protocol === "http:" && port === "443") {
    throw new PreviewExtractError("That website address uses a port that cannot be read.");
  }
  if (url.protocol === "https:" && port === "80") {
    throw new PreviewExtractError("That website address uses a port that cannot be read.");
  }
  const host = bareHostname(url.hostname);
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new PreviewExtractError("That website address is not a public site.");
  }
  if (isIP(host) !== 0) {
    if (isBlockedAddress(host)) {
      throw new PreviewExtractError("That website address is not a public site.");
    }
  } else if (!host.includes(".")) {
    throw new PreviewExtractError("That website address is not a public site.");
  }
  return url;
}

export type PublicDestination = {
  url: URL;
  address: string;
  family: number;
};

export function pinnedLookup(address: string, family: number): LookupFunction {
  return ((
    _hostname: string,
    options: unknown,
    callback?: (
      err: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void,
  ) => {
    const done = (typeof options === "function" ? options : callback) as (
      err: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void;
    if (options && typeof options === "object" && Boolean((options as { all?: boolean }).all)) {
      done(null, [{ address, family }]);
      return;
    }
    done(null, address, family);
  }) as LookupFunction;
}

export async function assertPublicDestination(raw: string): Promise<PublicDestination> {
  const url = readPublicHttpUrl(raw);
  const host = bareHostname(url.hostname);
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(host, { all: true });
  } catch {
    throw new PreviewExtractError("That website address could not be found.");
  }
  if (!records.length) {
    throw new PreviewExtractError("That website address could not be found.");
  }
  if (records.some((record) => isBlockedAddress(record.address))) {
    throw new PreviewExtractError("That website address is not a public site.");
  }
  const chosen = records[0]!;
  return { url, address: chosen.address, family: chosen.family || (chosen.address.includes(":") ? 6 : 4) };
}
