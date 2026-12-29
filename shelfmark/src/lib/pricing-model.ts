// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";
import { llmEnabled } from "./chat-engine";

export type PricingModelInput = {
  title: string;
  condition: string | null;
  currentPriceCents: number;
  copies: number;
  comps: Array<{ source: string; price_cents: number }>;
  floorCents: number;
};

export type PricingModelResult = {
  suggested_cents: number;
  rationale: string;
  source: "ai" | "rule-based";
};

type ModelClient = (input: PricingModelInput) => Promise<{ suggested_cents: number; rationale: string } | null>;
type FetchLike = typeof fetch;

const OUTPUT_TOKEN_LIMIT = 120;
const SYSTEM_PROMPT = "Suggest a used-book shelf price in US cents. Use only the comps provided. Never invent comps, sources, or URLs. Return JSON {\"suggested_cents\": number, \"rationale\": string}. Keep the rationale under 240 characters.";

let testClient: ModelClient | null = null;
let testFetch: FetchLike | null = null;

export function setPricingModelClientForTests(client: ModelClient | null): void {
  testClient = client;
}

export function setPricingFetchForTests(fetcher: FetchLike | null): void {
  testFetch = fetcher;
}

export function pricingModelKeyName(): "OPENAI_API_KEY" | "XAI_API_KEY" | null {
  if (process.env.OPENAI_API_KEY?.trim()) return "OPENAI_API_KEY";
  if (process.env.XAI_API_KEY?.trim()) return "XAI_API_KEY";
  return null;
}

export function pricingModelName(): string {
  if (process.env.OPENAI_API_KEY?.trim()) {
    return process.env.OPENAI_PRICING_MODEL?.trim() || "gpt-4o-mini";
  }
  return process.env.XAI_PRICING_MODEL?.trim() || "grok-4.3";
}

export function pricingOutputTokenLimit(): number {
  return OUTPUT_TOKEN_LIMIT;
}

function clampSuggestion(value: number, input: PricingModelInput): number {
  const max = Math.max(input.currentPriceCents * 3, input.floorCents, 5000);
  return Math.min(max, Math.max(input.floorCents, Math.round(value)));
}

function safeReason(value: string): string {
  return value.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 180);
}

function logProviderFailure(provider: "openai" | "xai", status: number | null, reason: string): void {
  console.error("pricing model call failed", { provider, status, reason: safeReason(reason) });
}

function userPrompt(input: PricingModelInput): string {
  return JSON.stringify({
    title: input.title,
    condition: input.condition,
    current_price_cents: input.currentPriceCents,
    copies_on_hand: input.copies,
    floor_cents: input.floorCents,
    comps: input.comps,
  });
}

async function callProvider(input: PricingModelInput): Promise<{ suggested_cents: number; rationale: string } | null> {
  if (testClient) return testClient(input);
  if (!llmEnabled()) return null;
  const openai = process.env.OPENAI_API_KEY?.trim();
  const xai = process.env.XAI_API_KEY?.trim();
  const provider = openai ? "openai" : "xai";
  const url = openai ? "https://api.openai.com/v1/chat/completions" : "https://api.grok.com/v1/chat/completions";
  const key = openai || xai;
  if (!key) return null;
  const model = pricingModelName();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const fetcher = testFetch ?? fetch;
  try {
    const body: Record<string, unknown> = {
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt(input) },
      ],
    };
    if (openai) body.max_tokens = OUTPUT_TOKEN_LIMIT;
    else {
      body.max_completion_tokens = OUTPUT_TOKEN_LIMIT;
      if (model === "grok-4.3" || model === "grok-4.3-latest") body.reasoning_effort = "none";
    }
    const response = await fetcher(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      logProviderFailure(provider, response.status, response.statusText || "provider rejected the request");
      return null;
    }
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      logProviderFailure(provider, response.status, "provider returned no message content");
      return null;
    }
    let parsed: { suggested_cents?: unknown; rationale?: unknown };
    try {
      parsed = JSON.parse(content) as { suggested_cents?: unknown; rationale?: unknown };
    } catch {
      logProviderFailure(provider, response.status, "provider returned unusable JSON");
      return null;
    }
    const cents = Number(parsed.suggested_cents);
    const rationale = typeof parsed.rationale === "string" ? parsed.rationale.trim() : "";
    if (!Number.isFinite(cents) || cents <= 0 || !rationale) {
      logProviderFailure(provider, response.status, "provider returned an unusable price suggestion");
      return null;
    }
    return { suggested_cents: clampSuggestion(cents, input), rationale: rationale.slice(0, 240) };
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? "provider call timed out" : "provider call failed";
    logProviderFailure(provider, null, reason);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function remainingAiPricingCalls(storeId: string): Promise<number> {
  const settings = await sqlOne<{ ai_pricing_daily_cap: number }>(
    `select coalesce(ai_pricing_daily_cap, 40) as ai_pricing_daily_cap from store_settings where store_id = $1`,
    [storeId],
  );
  const cap = settings?.ai_pricing_daily_cap ?? 40;
  const used = await sqlOne<{ call_count: number }>(
    `select call_count from pricing_ai_usage where store_id = $1 and usage_date = current_date`,
    [storeId],
  );
  return Math.max(0, cap - (used?.call_count ?? 0));
}

export async function claimAiPricingAttempt(storeId: string): Promise<boolean> {
  const settings = await sqlOne<{ ai_pricing_daily_cap: number }>(
    `select coalesce(ai_pricing_daily_cap, 40) as ai_pricing_daily_cap from store_settings where store_id = $1`,
    [storeId],
  );
  const cap = settings?.ai_pricing_daily_cap ?? 40;
  if (cap <= 0) return false;
  const claimed = await sqlOne<{ call_count: number }>(
    `insert into pricing_ai_usage (store_id, usage_date, call_count)
     values ($1, current_date, 1)
     on conflict (store_id, usage_date) do update
       set call_count = pricing_ai_usage.call_count + 1
       where pricing_ai_usage.call_count < $2
     returning call_count`,
    [storeId, cap],
  );
  return Boolean(claimed);
}

export async function suggestPriceWithModel(storeId: string, input: PricingModelInput): Promise<PricingModelResult | null> {
  if (testClient) {
    const result = await testClient(input);
    return result ? { ...result, source: "ai" } : null;
  }
  if (!llmEnabled()) return null;
  if (!(await claimAiPricingAttempt(storeId))) return null;
  const result = await callProvider(input);
  if (!result) return null;
  return { ...result, source: "ai" };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
