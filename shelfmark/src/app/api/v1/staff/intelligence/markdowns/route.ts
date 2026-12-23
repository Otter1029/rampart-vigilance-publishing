// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listMarkdownBatches, refreshStoreIntelligence } from "@/lib/intelligence-engine";
import { allowIntelligenceRefresh, requireIntelligenceManager, requireIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireIntelligenceSession(request);
  if (session instanceof Response) return session;
  const batches = await listMarkdownBatches(session.storeId);
  return json({ batches });
}

export async function POST(request: Request) {
  const session = await requireIntelligenceSession(request, true);
  if (session instanceof Response) return session;
  const blocked = requireIntelligenceManager(session);
  if (blocked) return blocked;
  if (!allowIntelligenceRefresh(session.storeId)) {
    return json({ error: "Wait a moment before drafting markdowns again." }, 429);
  }
  const summary = await refreshStoreIntelligence(session.storeId, session.userSub);
  const batches = await listMarkdownBatches(session.storeId);
  return json({ ok: true, ...summary, batches });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
