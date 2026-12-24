// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
const FIRST_PARTY_HOSTS = new Set([
  "cypressbound.apps.grok.bot",
  "cypressbound.com",
  "www.cypressbound.com",
]);

function hostnameOf(host: string): string {
  return host.trim().toLowerCase().split(":")[0] ?? "";
}

function isLoopbackHost(host: string): boolean {
  const hostname = hostnameOf(host);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "[::1]" || hostname === "::1";
}

export function embedOrigin(request: Request): string {
  const configured = process.env.CYPRESSBOUND_PUBLIC_ORIGIN?.trim().replace(/\/$/, "");
  if (configured) return configured;
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ?? "";
  const hostHeader = request.headers.get("host")?.trim() || new URL(request.url).host;
  const deployed = process.env.NODE_ENV === "production" || Boolean(process.env.CURSOR_APP_ID?.trim()) || Boolean(process.env.VERCEL?.trim());
  const forwardedFirstParty = FIRST_PARTY_HOSTS.has(hostnameOf(forwardedHost));
  const host = forwardedFirstParty ? forwardedHost : hostHeader;
  if (deployed && isLoopbackHost(host) && !forwardedFirstParty) return "https://cypressbound.apps.grok.bot";
  const local = isLoopbackHost(host);
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedFirstParty ? "https" : forwarded || (deployed && !local ? "https" : "http");
  return `${proto}://${host}`;
}

export function snippetForOrigin(snippet: string, origin: string): string {
  if (!snippet.includes("/widget/v1/chat.js")) return snippet;
  return snippet.replace(/src="[^"]*\/widget\/v1\/chat\.js"/, `src="${origin}/widget/v1/chat.js"`);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
