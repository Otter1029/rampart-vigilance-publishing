// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { assertWritable, requireSession } from "@/lib/auth";
import { json, readJson } from "@/lib/http";
import { clearSampleData, restoreSampleData } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const blocked = assertWritable(session);
  if (blocked) return blocked;
  const body = await readJson(request);
  if (body.enabled === true) {
    await restoreSampleData(session.store.id);
    return json({ ok: true, enabled: true, store_id: session.store.id });
  }
  await clearSampleData(session.store.id);
  return json({ ok: true, enabled: false, store_id: session.store.id });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
