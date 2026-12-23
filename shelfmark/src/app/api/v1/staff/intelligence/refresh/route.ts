// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { refreshStoreIntelligence } from "@/lib/intelligence-engine";
import { allowIntelligenceRefresh, requireIntelligenceManager, requireIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireIntelligenceSession(request, true);
  if (session instanceof Response) return session;
  const blocked = requireIntelligenceManager(session);
  if (blocked) return blocked;
  if (!allowIntelligenceRefresh(session.storeId)) {
    return json({ error: "Wait a moment before refreshing pricing and reorder advice again." }, 429);
  }
  const summary = await refreshStoreIntelligence(session.storeId, session.userSub);
  return json({ ok: true, ...summary });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
