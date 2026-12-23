// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession } from "@/lib/auth";
import { sql, sqlOne } from "@/lib/db";
import { json, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const row = await sqlOne<{ checklist_json: Record<string, unknown>; dismissed: boolean }>(
    `select checklist_json, dismissed from user_onboarding_state where store_id = $1 and user_sub = $2`,
    [session.store.id, session.identity.sub],
  );
  const settings = await sqlOne<{ onboarding_completed_at: string | null; onboarding_state: Record<string, unknown> }>(
    `select onboarding_completed_at::text, onboarding_state from store_settings where store_id = $1`,
    [session.store.id],
  );
  return json({
    checklist: row?.checklist_json ?? {},
    dismissed: row?.dismissed ?? false,
    onboarding_completed_at: settings?.onboarding_completed_at ?? null,
    onboarding_state: settings?.onboarding_state ?? {},
    role: session.role,
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  const checklist = body.checklist && typeof body.checklist === "object" ? body.checklist : {};
  const dismissed = body.dismissed === true;
  await sql(
    `insert into user_onboarding_state (store_id, user_sub, checklist_json, dismissed, updated_at)
     values ($1,$2,$3::jsonb,$4, now())
     on conflict (store_id, user_sub) do update
       set checklist_json = excluded.checklist_json, dismissed = excluded.dismissed, updated_at = now()`,
    [session.store.id, session.identity.sub, JSON.stringify(checklist), dismissed],
  );
  if (body.onboarding_state && typeof body.onboarding_state === "object") {
    await sql(
      `update store_settings set onboarding_state = coalesce(onboarding_state, '{}'::jsonb) || $2::jsonb, updated_at = now() where store_id = $1`,
      [session.store.id, JSON.stringify(body.onboarding_state)],
    );
  }
  if (body.complete === true) {
    await sql(`update store_settings set onboarding_completed_at = now(), updated_at = now() where store_id = $1`, [session.store.id]);
  }
  return json({ ok: true });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
