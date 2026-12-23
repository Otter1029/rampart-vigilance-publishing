// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { applyPricingDecision } from "@/lib/intelligence-engine";
import { requireIntelligenceManager, requireIntelligenceSession } from "@/lib/intelligence-access";
import { intOrNull, isUuid, json, readJson, text } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requireIntelligenceSession(request, true);
  if (session instanceof Response) return session;
  const blocked = requireIntelligenceManager(session);
  if (blocked) return blocked;
  const { id } = await context.params;
  if (!isUuid(id)) return json({ error: "Choose a pricing recommendation." }, 400);
  const body = await readJson(request);
  const status = text(body.status).toUpperCase();
  if (status !== "ACCEPTED" && status !== "OVERRIDDEN" && status !== "DISMISSED") {
    return json({ error: "Choose accept, override, or dismiss." }, 400);
  }
  const result = await applyPricingDecision({
    storeId: session.storeId,
    recommendationId: id,
    actor: session.userSub,
    status,
    overrideCents: intOrNull(body.override_cents),
  });
  if ("error" in result) return json({ error: result.error }, result.status);
  return json(result);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
