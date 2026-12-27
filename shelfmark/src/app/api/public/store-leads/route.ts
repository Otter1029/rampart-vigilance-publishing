// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readJson } from "@/lib/http";
import { rejectIfIpLimited } from "@/lib/rate-limit";
import { ensureStoreReady } from "@/lib/seed";
import {
  forwardStoreInterestLead,
  honeypotFilled,
  intakeExecUrl,
  markStoreInterestLeadSync,
  readStoreLead,
  saveStoreInterestLead,
} from "@/lib/store-leads";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const limited = await rejectIfIpLimited(request, "store-leads", 8);
  if (limited) return limited;
  await ensureStoreReady();
  const body = await readJson(request);
  if (honeypotFilled(body)) {
    return Response.json({ ok: true, ignored: true });
  }
  const parsed = readStoreLead(body);
  if (!parsed.lead) {
    return Response.json({ error: parsed.error || "Check the sign-up form and try again." }, { status: 400 });
  }
  const saved = await saveStoreInterestLead(parsed.lead);
  if (!intakeExecUrl()) {
    return Response.json({ ok: true, ref_id: saved.ref_id, synced_to_sheet: false });
  }
  const forwarded = await forwardStoreInterestLead(parsed.lead);
  if (forwarded.ok) {
    await markStoreInterestLeadSync(saved.id, "synced", forwarded.ref_id || "", "");
    return Response.json({
      ok: true,
      ref_id: forwarded.ref_id || saved.ref_id,
      synced_to_sheet: true,
    });
  }
  await markStoreInterestLeadSync(saved.id, "failed", "", forwarded.error || "Sheet sync failed.");
  return Response.json({ ok: true, ref_id: saved.ref_id, synced_to_sheet: false });
}
