// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listPricingRecommendations } from "@/lib/intelligence-engine";
import { requireIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireIntelligenceSession(request);
  if (session instanceof Response) return session;
  const recommendations = await listPricingRecommendations(session.storeId);
  return json({ recommendations });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
