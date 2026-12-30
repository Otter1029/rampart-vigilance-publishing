// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { listReorderSuggestions } from "@/lib/intelligence-engine";
import { withIntelligenceSession } from "@/lib/intelligence-access";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withIntelligenceSession(request, false, async (session) => {
    const suggestions = await listReorderSuggestions(session.storeId);
    return json({ suggestions });
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
