// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listReorderSuggestions } from "@/lib/intelligence-engine";
import { requireIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireIntelligenceSession(request);
  if (session instanceof Response) return session;
  const suggestions = await listReorderSuggestions(session.storeId);
  return json({ suggestions });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
