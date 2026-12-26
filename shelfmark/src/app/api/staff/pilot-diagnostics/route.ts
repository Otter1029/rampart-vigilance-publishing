// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "@/lib/db";
import { json } from "@/lib/http";
import { singleStorePilotOn } from "@/lib/pilot";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

function commitSha(): string {
  return (
    process.env.GIT_SHA?.trim()
    || process.env.CURSOR_COMMIT_SHA?.trim()
    || process.env.VERCEL_GIT_COMMIT_SHA?.trim()
    || "unknown"
  );
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const flagship = await sqlOne<{ is_flagship: boolean }>(
      `select is_flagship from stores where id = $1`,
      [session.storeId],
    );
    if (session.role !== "OWNER" || !flagship?.is_flagship) {
      return json({ error: "Only the flagship store owner can read the pilot safety check." }, 403);
    }
    const counts = await sqlOne<{ active_store_count: string; multi_store_pending_token_count: string }>(
      `select active_store_count::text, multi_store_pending_token_count::text
         from app_private.pilot_diagnostics()`,
    );
    return json({
      commitSha: commitSha(),
      timestamp: new Date().toISOString(),
      singleStorePilotEnabled: singleStorePilotOn(),
      activeStoreCount: Number(counts?.active_store_count ?? 0),
      multiStorePendingTokenCount: Number(counts?.multi_store_pending_token_count ?? 0),
    });
  });
}
