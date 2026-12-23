// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable } from "@/lib/auth";
import { sql } from "@/lib/db";
import { json, readJson } from "@/lib/http";
import { requireStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const session = await requireStaff(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  if (session.role !== "OWNER") return json({ error: "Only the owner can change widget origins." }, 403);
  const body = await readJson(request);
  const origins = Array.isArray(body.allowed_origins)
    ? body.allowed_origins.filter((value): value is string => typeof value === "string" && /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value))
    : [];
  if (process.env.NODE_ENV === "production" && origins.some((origin) => origin.includes("localhost") || origin.includes("127.0.0.1"))) {
    return json({ error: "Production widget origins must be https storefronts." }, 400);
  }
  await sql(
    `update store_public_keys set allowed_origins = $2 where store_id = $1 and is_active = true and revoked_at is null`,
    [session.store.id, origins],
  );
  return json({ ok: true, allowed_origins: origins });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
