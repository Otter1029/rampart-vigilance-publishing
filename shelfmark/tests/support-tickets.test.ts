// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mutationGuard } from "../src/lib/request-guard";
import { supportSecretWarning } from "../src/lib/support-pii";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";

const SRC = path.resolve(__dirname, "../src");
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function headers(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function walk(target: string): Promise<string[]> {
  const entries = await readdir(target, { withFileTypes: true }).catch(() => null);
  if (!entries) return [target];
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(target, entry.name);
    if (entry.isDirectory()) files.push(...await walk(next));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(next);
  }
  return files;
}

async function restoreDevOwner() {
  clearTenantContext();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`delete from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship.id]);
  await sql(
    `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
    ["user:dev", flagship.id, "Dev Viewer"],
  );
}

afterEach(async () => {
  await restoreDevOwner();
});

describe("support tickets", () => {
  it("creates sequential CB tickets, lists, filters, and stores a safe attachment", async () => {
    await restoreDevOwner();
    const { POST, GET } = await import("../src/app/api/support-tickets/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Scanner beeped but didn't add the book",
        description: "The USB scanner beeped on the floor screen and the title never appeared.",
        severity: "MAJOR",
        area: "Floor Scanning & Offline Queue",
        attachment_name: "scan.png",
        attachment_mime: "image/png",
        attachment_data: PNG,
        context_route: "Floor inventory",
        context_viewport: "390 × 844",
        context_app_version: "0.1.0",
        context_offline_queue: 2,
      }),
    }));
    const createdBody = await created.json() as { ticket?: { id: string; ticket_number: string; ticket_label: string; status: string; attachment_name: string | null }; error?: string };
    expect(created.status, createdBody.error).toBe(200);
    expect(createdBody.ticket?.ticket_number).toMatch(/^CB-\d{4}$/);
    expect(createdBody.ticket?.ticket_label).toBe(`#${createdBody.ticket?.ticket_number}`);
    expect(createdBody.ticket?.status).toBe("OPEN");
    expect(createdBody.ticket?.attachment_name).toBe("scan.png");

    const second = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Need help with a hold",
        description: "A customer asked about a hold that is ready.",
        severity: "MINOR",
        area: "Customer Portal & Holds",
      }),
    }));
    const secondBody = await second.json() as { ticket?: { ticket_seq?: number; ticket_number: string } };
    expect(second.status).toBe(200);
    expect(secondBody.ticket?.ticket_number).not.toBe(createdBody.ticket?.ticket_number);

    const listed = await GET(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram&severity=MAJOR&area=Floor%20Scanning%20%26%20Offline%20Queue", {
      headers: headers(),
    }));
    const listedBody = await listed.json() as { tickets: Array<{ id: string; severity: string; attachment_data: string | null }> };
    expect(listed.status).toBe(200);
    expect(listedBody.tickets.some((ticket) => ticket.id === createdBody.ticket?.id)).toBe(true);
    expect(listedBody.tickets.every((ticket) => ticket.severity === "MAJOR")).toBe(true);
    expect(listedBody.tickets.every((ticket) => ticket.attachment_data == null)).toBe(true);

    const { GET: detail } = await import("../src/app/api/support-tickets/[id]/route");
    const opened = await detail(new Request(`http://127.0.0.1:43123/api/support-tickets/${createdBody.ticket!.id}?store=the-printed-page-ingram`, {
      headers: headers(),
    }), { params: Promise.resolve({ id: createdBody.ticket!.id }) });
    const openedBody = await opened.json() as { ticket?: { attachment_data: string | null; context_offline_queue: number } };
    expect(opened.status).toBe(200);
    expect(openedBody.ticket?.attachment_data?.startsWith("data:image/png;base64,")).toBe(true);
    expect(openedBody.ticket?.context_offline_queue).toBe(2);
  });

  it("rejects oversized or unsafe attachments and warns on pasted secrets", async () => {
    await restoreDevOwner();
    expect(supportSecretWarning("token sq0atp-example", "nothing")).toMatch(/Square key/);
    expect(supportSecretWarning("ok", "Authorization Bearer abc.def")).toMatch(/sign-in token/);
    expect(supportSecretWarning("cb_pub_live_123", "ok")).toMatch(/public key/);
    expect(supportSecretWarning("card", "4111 1111 1111 1111")).toMatch(/16-digit/);
    expect(supportSecretWarning("Scanner missed a book", "Please look at the floor queue.")).toBe("");

    const { POST } = await import("../src/app/api/support-tickets/route");
    const badMime = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Bad file",
        description: "Trying to attach a text file.",
        severity: "MINOR",
        attachment_name: "notes.txt",
        attachment_mime: "text/plain",
        attachment_data: "data:text/plain;base64,SGVsbG8=",
      }),
    }));
    expect(badMime.status).toBe(400);

    const huge = Buffer.alloc(5 * 1024 * 1024 + 12, 1);
    huge[0] = 0x89; huge[1] = 0x50; huge[2] = 0x4e; huge[3] = 0x47;
    const tooBig = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Huge screenshot",
        description: "This file is too large.",
        severity: "MINOR",
        attachment_name: "huge.png",
        attachment_mime: "image/png",
        attachment_data: `data:image/png;base64,${huge.toString("base64")}`,
      }),
    }));
    expect(tooBig.status).toBe(400);
    expect(await tooBig.json()).toMatchObject({ error: expect.stringMatching(/5 MB/) });
  });

  it("filters tickets by the status saved after triage, fix, and verify", async () => {
    await restoreDevOwner();
    const { POST, GET } = await import("../src/app/api/support-tickets/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Status filter check",
        description: "This ticket moves through each support status.",
        severity: "MAJOR",
        area: "Something Else",
      }),
    }));
    const ticket = (await created.json() as { ticket: { id: string; ticket_number: string } }).ticket;
    expect(created.status).toBe(200);
    const { PATCH } = await import("../src/app/api/support-tickets/[id]/route");

    async function idsFor(status: string) {
      const listed = await GET(new Request(`http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram&status=${status}`, {
        headers: headers(),
      }));
      const body = await listed.json() as { tickets: Array<{ id: string; status: string }> };
      expect(listed.status).toBe(200);
      return body.tickets;
    }

    for (const status of ["TRIAGED", "FIXED", "VERIFIED"] as const) {
      const patched = await PATCH(new Request(`http://127.0.0.1:43123/api/support-tickets/${ticket.id}?store=the-printed-page-ingram`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ status }),
      }), { params: Promise.resolve({ id: ticket.id }) });
      expect(patched.status).toBe(200);
      const matching = await idsFor(status);
      expect(matching.some((row) => row.id === ticket.id && row.status === status)).toBe(true);
      expect(matching.every((row) => row.status === status)).toBe(true);
      for (const other of ["OPEN", "TRIAGED", "FIXED", "VERIFIED"].filter((value) => value !== status)) {
        const rows = await idsFor(other);
        expect(rows.some((row) => row.id === ticket.id)).toBe(false);
      }
      const titled = await idsFor(status[0] + status.slice(1).toLowerCase());
      expect(titled.some((row) => row.id === ticket.id)).toBe(true);
    }
  });

  it("lets clerks confirm a fix and keeps status notes with owners and managers", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const { POST } = await import("../src/app/api/support-tickets/route");
    const created = await POST(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        title: "Checkout froze",
        description: "Cash checkout stopped after the total.",
        severity: "BLOCKER",
        area: "Square Sync & Exports",
      }),
    }));
    const ticket = (await created.json() as { ticket: { id: string } }).ticket;
    const { PATCH } = await import("../src/app/api/support-tickets/[id]/route");

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship!.id]);
    const clerkBlocked = await PATCH(new Request(`http://127.0.0.1:43123/api/support-tickets/${ticket.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ status: "TRIAGED", triage_notes: "Looking now", support_team_tag: "T3" }),
    }), { params: Promise.resolve({ id: ticket.id }) });
    expect(clerkBlocked.status).toBe(403);

    await restoreDevOwner();
    const triaged = await PATCH(new Request(`http://127.0.0.1:43123/api/support-tickets/${ticket.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ status: "TRIAGED", triage_notes: "Reproduced on the counter.", support_team_tag: "T3" }),
    }), { params: Promise.resolve({ id: ticket.id }) });
    expect(triaged.status).toBe(200);
    const fixed = await PATCH(new Request(`http://127.0.0.1:43123/api/support-tickets/${ticket.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ status: "FIXED", triage_notes: "Checkout now finishes and prints a receipt." }),
    }), { params: Promise.resolve({ id: ticket.id }) });
    expect(fixed.status).toBe(200);

    await sql(`update store_memberships set role = 'CLERK' where user_sub = 'user:dev' and store_id = $1`, [flagship!.id]);
    const confirmed = await PATCH(new Request(`http://127.0.0.1:43123/api/support-tickets/${ticket.id}?store=the-printed-page-ingram`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ confirm_fixed: true }),
    }), { params: Promise.resolve({ id: ticket.id }) });
    const confirmedBody = await confirmed.json() as { ticket?: { status: string; triage_notes: string | null; support_team_tag: string | null } };
    expect(confirmed.status).toBe(200);
    expect(confirmedBody.ticket?.status).toBe("VERIFIED");
    expect(confirmedBody.ticket?.triage_notes).toMatch(/receipt/);
    expect(confirmedBody.ticket?.support_team_tag).toBe("T3");
  });

  it("keeps tickets inside the store and FORCE RLS on the new tables", async () => {
    await restoreDevOwner();
    const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
    const otherId = randomUUID();
    await sql(
      `insert into stores (id, slug, display_name, legal_entity_name, address, tax_rate_bps, timezone, is_flagship, square_location_name)
       values ($1,$2,'Other Shop','Other Shop','100 Main Street',825,'America/Chicago', false, 'Other Shop')`,
      [otherId, `other-shop-${otherId.slice(0, 8)}`],
    );
    await sql(`insert into store_settings (store_id) values ($1)`, [otherId]);
    await sql(
      `insert into support_tickets (
         store_id, ticket_seq, ticket_number, title, description, severity, area, created_by_sub
       ) values ($1, 1, 'CB-0001', 'Other store ticket', 'Should stay hidden', 'MINOR', 'Something Else', 'user:other')`,
      [otherId],
    );

    const { GET } = await import("../src/app/api/support-tickets/route");
    const listed = await GET(new Request("http://127.0.0.1:43123/api/support-tickets?store=the-printed-page-ingram", { headers: headers() }));
    const listedBody = await listed.json() as { tickets: Array<{ title: string }> };
    expect(listedBody.tickets.some((ticket) => ticket.title === "Other store ticket")).toBe(false);

    const forced = await sql<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('support_tickets', 'support_ticket_counters')`,
    );
    expect(forced).toHaveLength(2);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const visible = await runWithTenant({ userSub: "user:dev", storeId: flagship!.id, role: "OWNER" }, async () => {
      await sql(`set role cypressbound_app`);
      try {
        return await sql<{ title: string }>(`select title from support_tickets where title = 'Other store ticket'`);
      } finally {
        await sql(`reset role`).catch(() => undefined);
      }
    });
    expect(visible).toEqual([]);
  });

  it("requires the CSRF header, uses csrfFetch in the support UI, and keeps the shell copy plain", async () => {
    const blocked = await mutationGuard(new Request("http://127.0.0.1:43123/api/support-tickets", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:43123", host: "127.0.0.1:43123" },
      body: JSON.stringify({ title: "x" }),
    }));
    expect(blocked?.status).toBe(403);

    const modal = await readFile(path.join(SRC, "components/support/SupportTicketModal.tsx"), "utf8");
    const screen = await readFile(path.join(SRC, "components/support/SupportTicketsScreen.tsx"), "utf8");
    const app = await readFile(path.join(SRC, "components/CypressboundApp.tsx"), "utf8");
    expect(modal).toContain("csrfFetch(`/api/support-tickets?");
    expect(modal).toContain("Send Support Ticket");
    expect(modal).toContain("Report a Problem or Ask for Help");
    expect(modal).toContain("Please never paste passwords, Square connection codes, or credit card numbers.");
    expect(modal).not.toContain("API keys");
    const wizard = await readFile(path.join(SRC, "components/m3/SquareSyncWizard.tsx"), "utf8");
    const payments = await readFile(path.join(SRC, "components/m11/PaymentsSettingsCard.tsx"), "utf8");
    expect(wizard).toContain("squareEnvironment");
    expect(wizard).not.toContain('useState("SANDBOX")');
    expect(payments).toContain("squareEnvironmentLabel");
    expect(payments).not.toContain("Sandbox · live charges off");
    expect(screen).toContain("csrfFetch");
    expect(screen).toContain("Confirm Fixed");
    expect(screen).toContain("Support & Fix Notes");
    expect(app).toContain("Report a Bug / Support");
    expect(app).toContain("setError(\"\")");
    expect(app).toContain("quickStartStore.current === storeId");

    const files = [
      ...await walk(path.join(SRC, "components")),
      ...await walk(path.resolve(__dirname, "../public/widget")),
    ];
    const banned = ["idempotent", "formula-safe", "WCAG", "HID rapid-scan", "DRAFT PO", "CSV FIRST", "vercel.app", "Shadow DOM snippet", "header-only public key", "allowlisted origin"];
    const hits: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      for (const phrase of banned) {
        if (text.includes(phrase)) hits.push(`${path.relative(SRC, file)}: ${phrase}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
