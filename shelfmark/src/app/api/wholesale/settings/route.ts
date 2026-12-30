// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { json, readJson } from "@/lib/http";
import { loadWholesaleSettings, publicPartnerLinks, saveWholesaleSettings } from "@/lib/partner-links";
import { requireSameOrigin } from "@/lib/request-guard";
import { errorStatus, requireCounterStaff, requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireCounterStaff(session);
    if (blocked) return blocked;
    const settings = await loadWholesaleSettings(session.storeId);
    return json({
      settings: {
        ingram_account_number: settings.ingram_account_number,
        store_account_code: settings.store_san,
        bookshop_org_url: settings.bookshop_org_url,
        libro_fm_url: settings.libro_fm_url,
      },
      partners: publicPartnerLinks(settings),
    });
  });
}

export async function PATCH(request: Request) {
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
      const settings = await saveWholesaleSettings(session.storeId, {
        ingramAccountNumber: body.ingram_account_number,
        storeAccountCode: body.store_account_code,
        bookshopOrgUrl: body.bookshop_org_url,
        libroFmUrl: body.libro_fm_url,
      });
      return json({
        settings: {
          ingram_account_number: settings.ingram_account_number,
          store_account_code: settings.store_san,
          bookshop_org_url: settings.bookshop_org_url,
          libro_fm_url: settings.libro_fm_url,
        },
        partners: publicPartnerLinks(settings),
      });
    } catch (error) {
      const field = error && typeof error === "object" && "field" in error && (error.field === "bookshop" || error.field === "librofm")
        ? error.field
        : undefined;
      return json({
        error: error instanceof Error ? error.message : "Could not save those links.",
        ...(field ? { field } : {}),
      }, errorStatus(error, 400));
    }
  });
}
