// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const row = await sqlOne<{ ok: number }>(`select 1 as ok`);
    if (row?.ok !== 1) {
      return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    return Response.json({ ok: true, db: "ok" }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
