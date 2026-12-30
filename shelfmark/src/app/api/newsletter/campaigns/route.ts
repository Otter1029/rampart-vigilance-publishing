// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson, text } from "@/lib/http";
import {
  campaignPreviewHtml,
  countSubscribed,
  getCampaign,
  listCampaigns,
  loadNewsletterStore,
  publicCampaign,
  saveCampaign,
} from "@/lib/newsletter";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const url = new URL(request.url);
    const store = await loadNewsletterStore(session.storeId);
    const previewId = url.searchParams.get("preview");
    if (previewId) {
      const campaign = await getCampaign(session.storeId, previewId);
      if (!campaign) return json({ error: "That newsletter was not found." }, 404);
      const origin = new URL(request.url).origin;
      return json({
        campaign,
        html: await campaignPreviewHtml(session.storeId, campaign, origin),
        store,
        subscribed_count: await countSubscribed(session.storeId),
      });
    }
    return json({
      campaigns: await listCampaigns(session.storeId),
      store,
      subscribed_count: await countSubscribed(session.storeId),
    });
  });
}

export async function POST(request: Request) {
  if (!(await requireSameOrigin(request))) {
    return json({ error: "This request did not come from the CypressBound app.", code: "CSRF_FAILED" }, 403);
  }
  return withStaffStore(request, true, async (session) => {
    const staff = requireCounterStaff(session);
    if (staff) return staff;
    const manager = requireOwnerManager(session);
    if (manager) return manager;
    const body = await readJson(request);
    try {
      const campaign = await saveCampaign({
        storeId: session.storeId,
        id: text(body.id) || null,
        subject: body.subject,
        body: body.body_markdown ?? body.body,
        featuredItems: body.featured_item_ids ?? body.featured_items,
        featuredEvents: body.featured_events,
      });
      return json({
        campaign: publicCampaign(campaign),
        subscribed_count: await countSubscribed(session.storeId),
      }, text(body.id) ? 200 : 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not save that newsletter." }, errorStatus(error, 400));
    }
  });
}
