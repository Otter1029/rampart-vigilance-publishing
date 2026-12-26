// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
