// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne, withTransaction } from "./db";
import { isUuid, text } from "./http";
import { APP_VERSION, SUPPORT_AREAS } from "./support-copy";

export { APP_VERSION, SUPPORT_AREAS, screenLabel, suggestedAreaForScreen } from "./support-copy";

export const SUPPORT_SEVERITIES = ["BLOCKER", "MAJOR", "MINOR"] as const;
export const SUPPORT_STATUSES = ["OPEN", "TRIAGED", "FIXED", "VERIFIED"] as const;
export const SUPPORT_TEAM_TAGS = ["T1", "T2", "T3"] as const;

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_MIMES = ["image/png", "image/jpeg", "application/pdf"] as const;

export type SupportSeverity = (typeof SUPPORT_SEVERITIES)[number];
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export type SupportTeamTag = (typeof SUPPORT_TEAM_TAGS)[number];

export type SupportTicket = {
  id: string;
  store_id: string;
  ticket_seq: number;
  ticket_number: string;
  title: string;
  description: string;
  severity: SupportSeverity;
  area: string;
  status: SupportStatus;
  triage_notes: string | null;
  support_team_tag: SupportTeamTag | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_data: string | null;
  context_store_name: string | null;
  context_route: string | null;
  context_role: string | null;
  context_viewport: string | null;
  context_app_version: string | null;
  context_offline_queue: number;
  created_by_sub: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type SupportTicketListItem = Omit<SupportTicket, "attachment_data" | "description"> & {
  description: string;
};

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

function asSeverity(value: unknown): SupportSeverity {
  const next = text(value).toUpperCase();
  if (next === "BLOCKER" || next === "MAJOR" || next === "MINOR") return next;
  throw httpError("Choose how urgent this is: Blocker, Major, or Minor.", 400);
}

function asStatus(value: unknown): SupportStatus {
  const next = text(value).toUpperCase();
  if (next === "OPEN" || next === "TRIAGED" || next === "FIXED" || next === "VERIFIED") return next;
  throw httpError("Choose a ticket status: Open, Triaged, Fixed, or Verified.", 400);
}

export function normalizeSupportStatusFilter(value: unknown): string {
  const next = text(value).toUpperCase();
  if (!next || next === "ALL") return "";
  if (next === "OPEN" || next === "TRIAGED" || next === "FIXED" || next === "VERIFIED") return next;
  return next;
}

export function normalizeSupportSeverityFilter(value: unknown): string {
  const next = text(value).toUpperCase();
  if (!next || next === "ALL") return "";
  return next;
}

function asArea(value: unknown): string {
  const next = text(value);
  if (!next) return "Something Else";
  if ((SUPPORT_AREAS as readonly string[]).includes(next)) return next;
  throw httpError("Choose an area of the app from the list.", 400);
}

function asTeamTag(value: unknown): SupportTeamTag | null {
  if (value === null || value === undefined || value === "") return null;
  const next = text(value).toUpperCase();
  if (next === "T1" || next === "T2" || next === "T3") return next;
  throw httpError("Choose Counter / How-To, Square / Data / Exports, or App Bug.", 400);
}

function safeFileName(value: string): string {
  const base = value.replace(/[/\\]/g, "").replace(/[^\w.\- ()]/g, "").trim();
  return (base || "attachment").slice(0, 80);
}

function decodeAttachment(dataUrl: string): { mime: string; bytes: Buffer } {
  const match = dataUrl.match(/^data:([a-z0-9.+/-]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) throw httpError("Attach a PNG, JPG, or PDF file.", 400);
  const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  if (!(ALLOWED_ATTACHMENT_MIMES as readonly string[]).includes(mime)) {
    throw httpError("Attach a PNG, JPG, or PDF file.", 400);
  }
  const bytes = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!bytes.length) throw httpError("That file looks empty. Choose another screenshot or PDF.", 400);
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw httpError("That file is larger than 5 MB. Choose a smaller screenshot or PDF.", 400);
  if (mime === "image/png" && !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) {
    throw httpError("That PNG file could not be read. Choose another screenshot.", 400);
  }
  if (mime === "image/jpeg" && !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
    throw httpError("That JPG file could not be read. Choose another screenshot.", 400);
  }
  if (mime === "application/pdf" && bytes.subarray(0, 4).toString("utf8") !== "%PDF") {
    throw httpError("That PDF file could not be read. Choose another file.", 400);
  }
  return { mime, bytes };
}

export function formatTicketNumber(seq: number): string {
  return `CB-${String(seq).padStart(4, "0")}`;
}

export function displayTicketNumber(ticketNumber: string): string {
  return ticketNumber.startsWith("#") ? ticketNumber : `#${ticketNumber}`;
}

async function nextTicketSeq(storeId: string): Promise<number> {
  await sql(
    `insert into support_ticket_counters (store_id, last_number) values ($1, 0)
     on conflict (store_id) do nothing`,
    [storeId],
  );
  const row = await sqlOne<{ last_number: number }>(
    `update support_ticket_counters
        set last_number = last_number + 1
      where store_id = $1
      returning last_number`,
    [storeId],
  );
  if (!row) throw httpError("Could not assign a ticket number. Try again.", 500);
  return Number(row.last_number);
}

export async function createSupportTicket(input: {
  storeId: string;
  storeName: string;
  role: string;
  userSub: string;
  userName: string;
  title: unknown;
  description: unknown;
  severity: unknown;
  area: unknown;
  attachmentName?: unknown;
  attachmentMime?: unknown;
  attachmentData?: unknown;
  contextRoute?: unknown;
  contextViewport?: unknown;
  contextAppVersion?: unknown;
  contextOfflineQueue?: unknown;
}): Promise<SupportTicket> {
  const title = text(input.title);
  const description = text(input.description);
  if (!title) throw httpError("Add a short summary of the problem.", 400);
  if (title.length > 160) throw httpError("Keep the short summary under 160 characters.", 400);
  if (!description) throw httpError("Tell us what happened.", 400);
  if (description.length > 8000) throw httpError("Keep the description under 8,000 characters.", 400);
  const severity = asSeverity(input.severity);
  const area = asArea(input.area);

  let attachmentName: string | null = null;
  let attachmentMime: string | null = null;
  let attachmentData: string | null = null;
  const rawAttachment = typeof input.attachmentData === "string" ? input.attachmentData.trim() : "";
  if (rawAttachment) {
    const decoded = decodeAttachment(rawAttachment);
    attachmentMime = decoded.mime;
    attachmentName = safeFileName(text(input.attachmentName) || "attachment");
    attachmentData = `data:${decoded.mime};base64,${decoded.bytes.toString("base64")}`;
    const claimedMime = text(input.attachmentMime).toLowerCase();
    if (claimedMime && claimedMime !== decoded.mime && !(claimedMime === "image/jpg" && decoded.mime === "image/jpeg")) {
      throw httpError("The file type does not match the attached screenshot or PDF.", 400);
    }
  }

  const offline = Number(input.contextOfflineQueue ?? 0);
  const offlineQueue = Number.isFinite(offline) && offline > 0 ? Math.min(Math.round(offline), 100000) : 0;

  return withTransaction(async () => {
    const seq = await nextTicketSeq(input.storeId);
    const ticketNumber = formatTicketNumber(seq);
    const row = await sqlOne<SupportTicket>(
      `insert into support_tickets (
         store_id, ticket_seq, ticket_number, title, description, severity, area, status,
         attachment_name, attachment_mime, attachment_data,
         context_store_name, context_route, context_role, context_viewport, context_app_version, context_offline_queue,
         created_by_sub, created_by_name
       ) values (
         $1,$2,$3,$4,$5,$6,$7,'OPEN',
         $8,$9,$10,
         $11,$12,$13,$14,$15,$16,
         $17,$18
       )
       returning *`,
      [
        input.storeId,
        seq,
        ticketNumber,
        title,
        description,
        severity,
        area,
        attachmentName,
        attachmentMime,
        attachmentData,
        input.storeName,
        text(input.contextRoute) || "CypressBound",
        input.role,
        text(input.contextViewport) || null,
        text(input.contextAppVersion) || APP_VERSION,
        offlineQueue,
        input.userSub,
        input.userName || null,
      ],
    );
    if (!row) throw httpError("Could not save the support ticket.", 500);
    return row;
  });
}

export async function listSupportTickets(storeId: string, filters: {
  status?: string;
  severity?: string;
  area?: string;
}): Promise<SupportTicketListItem[]> {
  const status = normalizeSupportStatusFilter(filters.status);
  const severity = normalizeSupportSeverityFilter(filters.severity);
  const area = text(filters.area);
  const rows = await sql<SupportTicketListItem>(
    `select id, store_id, ticket_seq, ticket_number, title, description, severity, area, status,
            triage_notes, support_team_tag, attachment_name, attachment_mime,
            context_store_name, context_route, context_role, context_viewport, context_app_version, context_offline_queue,
            created_by_sub, created_by_name, created_at, updated_at
       from support_tickets
      where store_id = $1
        and ($2 = '' or upper(status) = $2)
        and ($3 = '' or upper(severity) = $3)
        and ($4 = '' or area = $4)
      order by created_at desc
      limit 200`,
    [storeId, status, severity, area === "ALL" ? "" : area],
  );
  return rows.filter((ticket) => {
    if (status && String(ticket.status).toUpperCase() !== status) return false;
    if (severity && String(ticket.severity).toUpperCase() !== severity) return false;
    if (area && area !== "ALL" && ticket.area !== area) return false;
    return true;
  });
}

export async function getSupportTicket(storeId: string, id: string): Promise<SupportTicket | null> {
  if (!isUuid(id)) return null;
  return sqlOne<SupportTicket>(
    `select * from support_tickets where store_id = $1 and id = $2`,
    [storeId, id],
  );
}

export async function updateSupportTicket(input: {
  storeId: string;
  id: string;
  role: string;
  confirmFixed?: boolean;
  status?: unknown;
  triageNotes?: unknown;
  supportTeamTag?: unknown;
}): Promise<SupportTicket> {
  const current = await getSupportTicket(input.storeId, input.id);
  if (!current) throw httpError("That support ticket was not found.", 404);
  const manager = input.role === "OWNER" || input.role === "CO_OWNER_MANAGER";

  if (input.confirmFixed) {
    if (current.status !== "FIXED") throw httpError("Confirm Fixed is available after support marks the ticket Fixed.", 400);
    const row = await sqlOne<SupportTicket>(
      `update support_tickets set status = 'VERIFIED', updated_at = now()
        where store_id = $1 and id = $2
        returning *`,
      [input.storeId, input.id],
    );
    if (!row) throw httpError("Could not confirm that ticket.", 500);
    return row;
  }

  if (!manager) throw httpError("Only an owner or manager can update ticket status or support notes.", 403);

  const nextStatus = input.status === undefined ? current.status : asStatus(input.status);
  const nextNotes = input.triageNotes === undefined ? current.triage_notes : (text(input.triageNotes) || null);
  const nextTag = input.supportTeamTag === undefined ? current.support_team_tag : asTeamTag(input.supportTeamTag);
  if (nextNotes && nextNotes.length > 8000) throw httpError("Keep support notes under 8,000 characters.", 400);

  const row = await sqlOne<SupportTicket>(
    `update support_tickets
        set status = $3,
            triage_notes = $4,
            support_team_tag = $5,
            updated_at = now()
      where store_id = $1 and id = $2
      returning *`,
    [input.storeId, input.id, nextStatus, nextNotes, nextTag],
  );
  if (!row) throw httpError("Could not update that ticket.", 500);
  return row;
}

export function publicTicket(ticket: SupportTicket, includeAttachment: boolean) {
  const status = String(ticket.status || "").toUpperCase();
  const severity = String(ticket.severity || "").toUpperCase();
  return {
    ...ticket,
    status: (status === "OPEN" || status === "TRIAGED" || status === "FIXED" || status === "VERIFIED" ? status : ticket.status) as SupportTicket["status"],
    severity: (severity === "BLOCKER" || severity === "MAJOR" || severity === "MINOR" ? severity : ticket.severity) as SupportTicket["severity"],
    ticket_label: displayTicketNumber(ticket.ticket_number),
    attachment_data: includeAttachment ? ticket.attachment_data : null,
  };
}
