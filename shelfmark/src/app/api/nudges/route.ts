// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { requireSession } from "@/lib/auth";
import { json } from "@/lib/http";
import { loadStoreNudges } from "@/lib/nudges";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof Response) return session;
  const nudges = await loadStoreNudges(session.store.id);
  return json({ nudges });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
