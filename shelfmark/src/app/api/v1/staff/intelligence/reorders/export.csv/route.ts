// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { exportOpenReorderCsv } from "@/lib/intelligence-engine";
import { requireIntelligenceSession } from "@/lib/intelligence-access";
import { csvResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireIntelligenceSession(request);
  if (session instanceof Response) return session;
  const csv = await exportOpenReorderCsv(session.storeId);
  return csvResponse("ingram-draft-po.csv", csv);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
