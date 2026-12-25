// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { resetPersistedRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function localE2eServer(request: Request): boolean {
  if ((process.env.CURSOR_APP_ID ?? "").trim() || (process.env.DATABASE_URL ?? "").trim()) return false;
  const dataDir = process.env.CYPRESSBOUND_PGLITE_DIR ?? "";
  if (!dataDir.includes(".pglite-e2e")) return false;
  const host = (request.headers.get("host") || "").split(":")[0]?.trim().toLowerCase();
  return host === "127.0.0.1" || host === "localhost";
}

export async function POST(request: Request) {
  if (!localE2eServer(request)) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  await resetPersistedRateLimits();
  return Response.json({ ok: true }, { headers: { "cache-control": "private, no-store" } });
}
