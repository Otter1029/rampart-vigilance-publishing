// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listMarkdownBatches, refreshStoreIntelligence } from "@/lib/intelligence-engine";
import { allowIntelligenceRefresh, requireIntelligenceManager, withIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withIntelligenceSession(request, false, async (session) => {
    const batches = await listMarkdownBatches(session.storeId);
    return json({ batches });
  });
}

export async function POST(request: Request) {
    return withIntelligenceSession(request, true, async (session) => {
    const blocked = requireIntelligenceManager(session);
    if (blocked) return blocked;
    if (!allowIntelligenceRefresh(session.storeId)) {
      return json({ error: "Wait a moment before drafting markdowns again." }, 429);
    }
    const summary = await refreshStoreIntelligence(session.storeId, session.userSub);
    const batches = await listMarkdownBatches(session.storeId);
    return json({ ok: true, ...summary, batches });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
