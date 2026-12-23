// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export function embedOrigin(request: Request): string {
  const configured = process.env.CYPRESSBOUND_PUBLIC_ORIGIN?.trim().replace(/\/$/, "");
  if (configured) return configured;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
    || request.headers.get("host")?.trim()
    || new URL(request.url).host;
  const local = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const deployed = process.env.NODE_ENV === "production" || Boolean(process.env.CURSOR_APP_ID?.trim()) || Boolean(process.env.VERCEL?.trim());
  const proto = forwarded || (deployed && !local ? "https" : "http");
  return `${proto}://${host}`;
}

export function snippetForOrigin(snippet: string, origin: string): string {
  if (!snippet.includes("/widget/v1/chat.js")) return snippet;
  return snippet.replace(/src="[^"]*\/widget\/v1\/chat\.js"/, `src="${origin}/widget/v1/chat.js"`);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
