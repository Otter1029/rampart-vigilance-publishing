// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { revertMarkdownBatch } from "@/lib/intelligence-engine";
import { requireIntelligenceManager, requireIntelligenceSession } from "@/lib/intelligence-access";
import { isUuid, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireIntelligenceSession(request, true);
  if (session instanceof Response) return session;
  const blocked = requireIntelligenceManager(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Choose a markdown batch." }, 400);
  const result = await revertMarkdownBatch(session.storeId, id, session.userSub);
  if ("error" in result) return json({ error: result.error }, result.status);
  return json(result);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
