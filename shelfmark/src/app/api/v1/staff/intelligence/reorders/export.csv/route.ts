// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { exportOpenReorderCsv } from "@/lib/intelligence-engine";
import { withIntelligenceSession } from "@/lib/intelligence-access";
import { csvResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    return withIntelligenceSession(request, false, async (session) => {
    const csv = await exportOpenReorderCsv(session.storeId);
    return csvResponse("ingram-draft-po.csv", csv);
  });
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
