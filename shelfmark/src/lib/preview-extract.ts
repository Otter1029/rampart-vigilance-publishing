// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import http from "node:http";
import https from "node:https";
import { assertPublicDestination, pinnedLookup, PreviewExtractError, type PublicDestination } from "./preview-ssrf";

const MAX_HTML_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8000;

export type PreviewExtract = {
  store_name: string;
  tagline: string;
  logo_url: string;
  hero_url: string;
  theme_color: string;
  address: string;
  city_state: string;
  hours: string;
  social_links: string[];
  website: string;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decodeEntities(match?.[2] || match?.[3] || match?.[4] || "");
}

function metaContent(html: string, key: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const property = attr(tag, "property") || attr(tag, "name");
    if (property.toLowerCase() === key.toLowerCase()) return attr(tag, "content");
  }
  return "";
}

function linkHref(html: string, relPart: string): string {
  const tags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const rel = attr(tag, "rel").toLowerCase();
    if (rel.split(/\s+/).includes(relPart) || rel.includes(relPart)) return attr(tag, "href");
  }
  return "";
}

function pageTitle(html: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeEntities(match?.[1] || "");
  const cleaned = title.split(/\s+[|\-–—]\s+/)[0]?.trim() || title;
  return cleaned.slice(0, 160);
}

function asText(value: unknown): string {
  if (typeof value === "string") return decodeEntities(value);
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && "url" in value) return asText((value as { url?: unknown }).url);
  if (value && typeof value === "object" && "@id" in value) return asText((value as { "@id"?: unknown })["@id"]);
  return "";
}

function walkJson(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walkJson(item, visit);
    return;
  }
  if (!value || typeof value !== "object") return;
  const node = value as Record<string, unknown>;
  visit(node);
  if (node["@graph"]) walkJson(node["@graph"], visit);
}

function jsonLdNodes(html: string): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const blocks = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const block of blocks) {
    try {
      walkJson(JSON.parse(block[1] || "null"), (node) => nodes.push(node));
    } catch {
      // Ignore a broken public metadata block and keep reading the page.
    }
  }
  return nodes;
}

function firstJson(nodes: Record<string, unknown>[], key: string): string {
  for (const node of nodes) {
    const text = asText(node[key]);
    if (text) return text;
  }
  return "";
}

function addressFrom(nodes: Record<string, unknown>[]): { address: string; city_state: string } {
  for (const node of nodes) {
    const raw = node.address;
    if (typeof raw === "string" && raw.trim()) {
      return { address: decodeEntities(raw).slice(0, 200), city_state: "" };
    }
    if (!raw || typeof raw !== "object") continue;
    const place = raw as Record<string, unknown>;
    const street = asText(place.streetAddress);
    const city = asText(place.addressLocality);
    const region = asText(place.addressRegion);
    const postal = asText(place.postalCode);
    const cityState = [city, region].filter(Boolean).join(", ");
    const address = [street, cityState, postal].filter(Boolean).join(", ");
    if (address || cityState) return { address: address.slice(0, 200), city_state: cityState.slice(0, 120) };
  }
  return { address: "", city_state: "" };
}

function hoursFrom(nodes: Record<string, unknown>[]): string {
  for (const node of nodes) {
    const raw = node.openingHours;
    if (typeof raw === "string" && raw.trim()) return decodeEntities(raw).slice(0, 200);
    if (Array.isArray(raw)) {
      const hours = raw.map((item) => asText(item)).filter(Boolean).join("; ");
      if (hours) return hours.slice(0, 200);
    }
  }
  return "";
}

function httpsUrl(raw: string, base: string): string {
  if (!raw) return "";
  try {
    const url = new URL(raw, base);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function socialLinks(html: string, nodes: Record<string, unknown>[], base: string): string[] {
  const found = new Set<string>();
  for (const node of nodes) {
    const same = node.sameAs;
    const list = Array.isArray(same) ? same : same ? [same] : [];
    for (const item of list) {
      const href = httpsUrl(asText(item), base);
      if (href) found.add(href);
    }
  }
  const hrefs = html.matchAll(/\bhref\s*=\s*("([^"]+)"|'([^']+)')/gi);
  for (const match of hrefs) {
    const href = httpsUrl(match[2] || match[3] || "", base);
    if (!href) continue;
    if (/instagram\.com|facebook\.com|twitter\.com|(^|\.)x\.com\//i.test(href)) found.add(href);
  }
  return [...found].slice(0, 8);
}

export function extractBusinessMetadata(html: string, pageUrl: string): PreviewExtract {
  const nodes = jsonLdNodes(html);
  const place = addressFrom(nodes);
  const logo = httpsUrl(firstJson(nodes, "logo"), pageUrl)
    || httpsUrl(linkHref(html, "apple-touch-icon"), pageUrl)
    || httpsUrl(linkHref(html, "icon"), pageUrl);
  const hero = httpsUrl(metaContent(html, "og:image"), pageUrl)
    || httpsUrl(metaContent(html, "twitter:image"), pageUrl)
    || httpsUrl(firstJson(nodes, "image"), pageUrl);
  return {
    store_name: (metaContent(html, "og:site_name") || firstJson(nodes, "name") || pageTitle(html)).slice(0, 160),
    tagline: (metaContent(html, "og:description") || metaContent(html, "description") || firstJson(nodes, "description")).slice(0, 240),
    logo_url: logo,
    hero_url: hero,
    theme_color: metaContent(html, "theme-color").slice(0, 32),
    address: place.address,
    city_state: place.city_state,
    hours: hoursFrom(nodes),
    social_links: socialLinks(html, nodes, pageUrl),
    website: pageUrl,
  };
}

function contentAllowed(type: string): boolean {
  const value = type.toLowerCase();
  if (!value) return true;
  return value.includes("text/html") || value.includes("application/xhtml") || value.includes("text/plain");
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

async function readCapped(stream: NodeJS.ReadableStream & { destroy?: () => void }): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const value of stream) {
    const bytes = value instanceof Uint8Array ? value : Buffer.from(String(value));
    if (!bytes.byteLength) continue;
    const remaining = MAX_HTML_BYTES - size;
    if (remaining <= 0) break;
    const chunk = bytes.byteLength > remaining ? bytes.subarray(0, remaining) : bytes;
    chunks.push(chunk);
    size += chunk.byteLength;
    if (size >= MAX_HTML_BYTES) break;
  }
  stream.destroy?.();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

type PinnedResponse = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: http.IncomingMessage;
};

export function requestPinnedPage(destination: PublicDestination): Promise<PinnedResponse> {
  const client = destination.url.protocol === "https:" ? https : http;
  const port = destination.url.port || (destination.url.protocol === "https:" ? "443" : "80");
  return new Promise((resolve, reject) => {
    const request = client.request({
      protocol: destination.url.protocol,
      hostname: destination.url.hostname,
      servername: destination.url.hostname,
      port,
      path: `${destination.url.pathname}${destination.url.search}`,
      method: "GET",
      headers: {
        Host: destination.url.host,
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
        "Accept-Encoding": "identity",
        "User-Agent": "CypressBoundPreview/1.0",
      },
      lookup: pinnedLookup(destination.address, destination.family) as NonNullable<https.RequestOptions["lookup"]>,
      autoSelectFamily: false,
      timeout: TIMEOUT_MS,
    } as https.RequestOptions & { autoSelectFamily: false }, (response) => {
      resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: response,
      });
    });
    request.on("timeout", () => {
      request.destroy();
      reject(new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502));
    });
    request.on("error", () => {
      reject(new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502));
    });
    request.end();
  });
}

export async function extractFromPublicWebsite(rawUrl: string): Promise<PreviewExtract> {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const destination = await assertPublicDestination(current);
    let response: PinnedResponse;
    try {
      response = await requestPinnedPage(destination);
    } catch (error) {
      if (error instanceof PreviewExtractError) throw error;
      throw new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502);
    }
    if (response.status >= 300 && response.status < 400) {
      response.body.resume();
      const location = headerValue(response.headers.location);
      if (!location || hop === MAX_REDIRECTS) {
        throw new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502);
      }
      current = new URL(location, destination.url).toString();
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      response.body.resume();
      throw new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502);
    }
    const type = headerValue(response.headers["content-type"]);
    if (!contentAllowed(type)) {
      response.body.resume();
      throw new PreviewExtractError("That website did not return a readable page.");
    }
    const html = await readCapped(response.body);
    if (!type && !/^\s*</.test(html)) {
      throw new PreviewExtractError("That website did not return a readable page.");
    }
    return extractBusinessMetadata(html, destination.url.toString());
  }
  throw new PreviewExtractError("That website could not be read. You can still fill in the preview by hand.", 502);
}
