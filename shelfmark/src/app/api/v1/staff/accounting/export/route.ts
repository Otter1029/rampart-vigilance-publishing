// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { buildJournal, formulaSafeCsv, journalBalanced, renderQboCsv, renderXeroCsv } from "@/lib/accounting-export";
import { sql } from "@/lib/db";
import { csvResponse, json } from "@/lib/http";
import { requireOwnerManager } from "@/lib/staff-roles";
import { withStaffStore } from "@/lib/staff-store";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  return withStaffStore(request, false, async (session) => {
    const blocked = requireOwnerManager(session);
    if (blocked) return blocked;
    const url = new URL(request.url);
    const system = (url.searchParams.get("system") || "QBO").toUpperCase();
    const start = url.searchParams.get("start") || "";
    const end = url.searchParams.get("end") || start;
    if (system !== "QBO" && system !== "XERO") return json({ error: "Choose QBO or XERO." }, 400);
    if (!DATE.test(start) || !DATE.test(end) || end < start) {
      return json({ error: "Send start and end as YYYY-MM-DD." }, 400);
    }
    const journal = await buildJournal(session.storeId, start, end);
    if (!journalBalanced(journal.debit_cents, journal.credit_cents)) {
      return json({ error: "Journal is out of balance.", code: "UNBALANCED_JOURNAL" }, 422);
    }
    const journalNo = `CB-${start.replaceAll("-", "")}`;
    const csv = system === "XERO"
      ? renderXeroCsv(journal.lines, `CypressBound ${start} to ${end}`, end, {
        taxRate: journal.map.tax_rate_name,
        trackingName: journal.map.tracking_name,
        trackingOption: journal.map.tracking_option,
      })
      : renderQboCsv(journal.lines, journalNo, end);
    if (!formulaSafeCsv(csv)) {
      return json({ error: "Export blocked because a cell failed formula-injection checks." }, 500);
    }
    await sql(
      `insert into accounting_export_runs (
         store_id, target_system, period_start, period_end, journal_line_count,
         total_debits_cents, total_credits_cents, generated_by
       ) values ($1,$2,$3::date,$4::date,$5,$6,$7,$8)`,
      [session.storeId, system, start, end, journal.lines.length, journal.debit_cents, journal.credit_cents, session.userSub],
    );
    if (url.searchParams.get("preview") === "1") {
      return json({
        system,
        start,
        end,
        lines: journal.lines,
        total_debits_cents: journal.debit_cents,
        total_credits_cents: journal.credit_cents,
        balanced: true,
      });
    }
    return csvResponse(`cypressbound-${system.toLowerCase()}-${start}-${end}.csv`, csv);
  });
}
