// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne } from "./db";
import { text } from "./http";

export const STORE_LEAD_PLANS = ["$49/mo", "$499/yr"] as const;
export type StoreLeadPlan = (typeof STORE_LEAD_PLANS)[number];

export const DEFAULT_ENTITY1_INTAKE_EXEC_URL =
  "https://script.google.com/macros/s/AKfycbxNCvtB_huo8GehZCzDOKTI5ZogFwMdXgVcV9nU3o3Wfp7kby8D3Ohx10YoLQNWoiwg/exec";

export type StoreLeadInput = {
  store_name: string;
  owner_contact_name: string;
  email: string;
  phone: string;
  city_state: string;
  website_socials: string;
  current_pos_inventory: string;
  approx_title_count: string;
  plan_interest: StoreLeadPlan;
  notes: string;
  branding_services: boolean;
};

export const BRANDING_SERVICES_NOTE = "[Add-on requested: RVP Branding & Storefront Design Services]";

export type StoreInterestLead = {
  id: string;
  ref_id: string;
  store_name: string;
  owner_contact_name: string;
  email: string;
  phone: string | null;
  city_state: string | null;
  website_socials: string | null;
  current_pos_inventory: string | null;
  approx_title_count: string | null;
  plan_interest: string;
  notes: string | null;
  source: string;
  source_page: string;
  sheet_sync_status: string;
  sheet_ref_id: string | null;
  sheet_error: string | null;
  created_at: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readStoreLead(body: Record<string, unknown>): { lead?: StoreLeadInput; error?: string } {
  const store_name = text(body.store_name).slice(0, 160);
  const owner_contact_name = text(body.owner_contact_name).slice(0, 160);
  const email = text(body.email).slice(0, 200).toLowerCase();
  const plan = text(body.plan_interest) || "$49/mo";
  if (!store_name) return { error: "Enter the store name." };
  if (!owner_contact_name) return { error: "Enter the owner or contact name." };
  if (!EMAIL.test(email)) return { error: "Enter a valid email address." };
  if (plan !== "$49/mo" && plan !== "$499/yr") return { error: "Choose the monthly or yearly founder plan." };
  const branding = body.branding_services === true || body.branding_services === "true";
  let notes = text(body.notes).slice(0, 2000);
  if (branding && !notes.includes(BRANDING_SERVICES_NOTE)) {
    const room = Math.max(0, 2000 - BRANDING_SERVICES_NOTE.length - 1);
    notes = notes ? `${notes.slice(0, room)}\n${BRANDING_SERVICES_NOTE}` : BRANDING_SERVICES_NOTE;
  }
  return {
    lead: {
      store_name,
      owner_contact_name,
      email,
      phone: text(body.phone).slice(0, 40),
      city_state: text(body.city_state).slice(0, 120),
      website_socials: text(body.website_socials).slice(0, 300),
      current_pos_inventory: text(body.current_pos_inventory).slice(0, 200),
      approx_title_count: text(body.approx_title_count).slice(0, 80),
      plan_interest: plan,
      notes,
      branding_services: branding,
    },
  };
}

export function honeypotFilled(body: Record<string, unknown>): boolean {
  return text(body.website_hp).length > 0;
}

export async function saveStoreInterestLead(lead: StoreLeadInput): Promise<{ id: string; ref_id: string }> {
  const row = await sqlOne<{ id: string; ref_id: string }>(
    `select id, ref_id from app_private.submit_store_interest_lead($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      lead.store_name,
      lead.owner_contact_name,
      lead.email,
      lead.phone,
      lead.city_state,
      lead.website_socials,
      lead.current_pos_inventory,
      lead.approx_title_count,
      lead.plan_interest,
      lead.notes,
      "cypressbound-app-get-started",
      "https://cypressbound.apps.grok.bot/get-started",
    ],
  );
  if (!row) throw new Error("Could not save the bookstore sign-up.");
  return row;
}

export async function markStoreInterestLeadSync(
  id: string,
  status: "pending" | "synced" | "failed",
  sheetRefId: string,
  sheetError: string,
): Promise<void> {
  await sqlOne(
    `select app_private.update_store_interest_lead_sync($1, $2, $3, $4)`,
    [id, status, sheetRefId, sheetError],
  );
}

export function intakeExecUrl(): string | null {
  const configured = process.env.ENTITY1_INTAKE_EXEC_URL?.trim();
  if (configured === "disabled" || process.env.NODE_ENV === "test") return null;
  return configured || DEFAULT_ENTITY1_INTAKE_EXEC_URL;
}

export async function forwardStoreInterestLead(lead: StoreLeadInput): Promise<{ ok: boolean; ref_id?: string; error?: string }> {
  const url = intakeExecUrl();
  if (!url) return { ok: false, error: "Sheet sync is off." };
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        form_type: "cypressbound_store_signup",
        store_name: lead.store_name,
        owner_contact_name: lead.owner_contact_name,
        email: lead.email,
        phone: lead.phone,
        city_state: lead.city_state,
        website_socials: lead.website_socials,
        current_pos_inventory: lead.current_pos_inventory,
        approx_title_count: lead.approx_title_count,
        plan_interest: lead.plan_interest,
        notes: lead.notes,
        ...(lead.branding_services ? { branding_services: true } : {}),
        source: "cypressbound-app-get-started",
        source_page: "https://cypressbound.apps.grok.bot/get-started",
        website_hp: "",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await response.text();
    let parsed: { ok?: boolean; ref_id?: string } = {};
    try {
      parsed = JSON.parse(raw) as { ok?: boolean; ref_id?: string };
    } catch {
      return { ok: false, error: "The signup sheet did not return a readable reply." };
    }
    if (!response.ok || parsed.ok !== true) {
      return { ok: false, error: "The signup sheet did not accept this request." };
    }
    return { ok: true, ref_id: typeof parsed.ref_id === "string" ? parsed.ref_id : undefined };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The signup sheet could not be reached.";
    return { ok: false, error: message.slice(0, 300) };
  }
}
