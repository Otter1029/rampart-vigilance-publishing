// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "@/lib/db";
import { csvResponse, json } from "@/lib/http";
import { withStaffStore } from "@/lib/staff-store";
import type { StoreInterestLead } from "@/lib/store-leads";

export const dynamic = "force-dynamic";

function csvCell(value: string | null): string {
  const text = value ?? "";
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const flagship = await sqlOne<{ is_flagship: boolean }>(
      `select is_flagship from stores where id = $1`,
      [session.storeId],
    );
    if (session.role !== "OWNER" || !flagship?.is_flagship) {
      return json({ error: "Only the flagship store owner can read bookstore sign-ups." }, 403);
    }
    const leads = await sql<StoreInterestLead>(`select * from app_private.list_store_interest_leads()`);
    const format = new URL(request.url).searchParams.get("format");
    if (format === "csv") {
      const header = [
        "ref_id", "store_name", "owner_contact_name", "email", "phone", "city_state", "website_socials",
        "current_pos_inventory", "approx_title_count", "plan_interest", "notes", "sheet_sync_status",
        "sheet_ref_id", "created_at",
      ];
      const lines = [
        header.join(","),
        ...leads.map((lead) => header.map((key) => csvCell(String(lead[key as keyof StoreInterestLead] ?? ""))).join(",")),
      ];
      return csvResponse("bookstore-signups.csv", `${lines.join("\n")}\n`);
    }
    return json({ leads });
  });
}
