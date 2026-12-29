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

let testClient: ModelClient | null = null;

export function setPricingModelClientForTests(client: ModelClient | null): void {
  testClient = client;
}

export function pricingModelKeyName(): "OPENAI_API_KEY" | "XAI_API_KEY" | null {
  if (process.env.OPENAI_API_KEY?.trim()) return "OPENAI_API_KEY";
  if (process.env.XAI_API_KEY?.trim()) return "XAI_API_KEY";
  return null;
}

function clampSuggestion(value: number, input: PricingModelInput): number {
  const max = Math.max(input.currentPriceCents * 3, input.floorCents, 5000);
  return Math.min(max, Math.max(input.floorCents, Math.round(value)));
}

async function callProvider(input: PricingModelInput): Promise<{ suggested_cents: number; rationale: string } | null> {
  if (testClient) return testClient(input);
  if (!llmEnabled()) return null;
  const openai = process.env.OPENAI_API_KEY?.trim();
  const xai = process.env.XAI_API_KEY?.trim();
  const url = openai ? "https://api.openai.com/v1/chat/completions" : "https://api.x.ai/v1/chat/completions";
  const key = openai || xai;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: openai ? "gpt-4o-mini" : "grok-2-latest",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Suggest a used-book shelf price in US cents. Use only the comps provided. Never invent comps, sources, or URLs. Return JSON {\"suggested_cents\": number, \"rationale\": string}. Keep the rationale under 240 characters.",
          },
          {
            role: "user",
            content: JSON.stringify({
              title: input.title,
              condition: input.condition,
              current_price_cents: input.currentPriceCents,
              copies_on_hand: input.copies,
              floor_cents: input.floorCents,
              comps: input.comps,
            }),
          },
        ],
      }),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as { suggested_cents?: unknown; rationale?: unknown };
    const cents = Number(parsed.suggested_cents);
    const rationale = typeof parsed.rationale === "string" ? parsed.rationale.trim() : "";
    if (!Number.isFinite(cents) || cents <= 0 || !rationale) return null;
    return { suggested_cents: clampSuggestion(cents, input), rationale: rationale.slice(0, 240) };
  } catch {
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

export async function recordAiPricingCall(storeId: string): Promise<void> {
  await sql(
    `insert into pricing_ai_usage (store_id, usage_date, call_count)
     values ($1, current_date, 1)
     on conflict (store_id, usage_date) do update set call_count = pricing_ai_usage.call_count + 1`,
    [storeId],
  );
}

export async function suggestPriceWithModel(storeId: string, input: PricingModelInput): Promise<PricingModelResult | null> {
  if ((await remainingAiPricingCalls(storeId)) <= 0) return null;
  const result = await callProvider(input);
  if (!result) return null;
  await recordAiPricingCall(storeId);
  return { ...result, source: "ai" };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
