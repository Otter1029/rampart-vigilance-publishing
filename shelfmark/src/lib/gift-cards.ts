// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomBytes } from "node:crypto";
import { sql, sqlOne, withTransaction, type SqlQuery } from "./db";

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export type GiftCardRow = {
  id: string;
  store_id: string;
  card_type: "PHYSICAL" | "DIGITAL";
  code_hash: string;
  code_last4: string;
  initial_balance_cents: number;
  current_balance_cents: number;
  recipient_name: string | null;
  recipient_email: string | null;
  status: "ACTIVE" | "DEPLETED" | "SUSPENDED" | "VOIDED";
};

export function normalizeGiftCardCode(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

export function hashGiftCardCode(storeId: string, code: string): string {
  return createHash("sha256").update(`${storeId}:${normalizeGiftCardCode(code)}`).digest("hex");
}

export function generateGiftCardCode(): string {
  const bytes = randomBytes(12);
  let body = "";
  for (const byte of bytes) body += ALPHABET[byte % ALPHABET.length];
  return `CB-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export function publicGiftCardView(row: { status: string; code_last4: string; current_balance_cents: number }) {
  return {
    status: row.status,
    code_last4: row.code_last4,
    current_balance_cents: row.current_balance_cents,
  };
}

async function lockCard(query: SqlQuery, storeId: string, codeHash: string): Promise<GiftCardRow | null> {
  const rows = await query<GiftCardRow>(
    `select id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
            recipient_name, recipient_email, status
       from gift_cards
      where store_id = $1 and code_hash = $2
      for update`,
    [storeId, codeHash],
  );
  return rows[0] ?? null;
}

export async function issueGiftCard(input: {
  storeId: string;
  cardType: "PHYSICAL" | "DIGITAL";
  amountCents: number;
  actor: string;
  idempotencyKey: string;
  code?: string;
  recipientName?: string | null;
  recipientEmail?: string | null;
}): Promise<{ card: GiftCardRow; code: string; replayed: boolean }> {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > 100000) {
    throw Object.assign(new Error("Gift card amount must be between 1 and 100000 cents."), { status: 400 });
  }
  const code = input.code ? normalizeGiftCardCode(input.code) : normalizeGiftCardCode(generateGiftCardCode());
  if (code.length < 8) throw Object.assign(new Error("Gift card code is too short."), { status: 400 });
  const last4 = code.slice(-4);
  const codeHash = hashGiftCardCode(input.storeId, code);

  return withTransaction(async (query) => {
    const prior = await query<GiftCardRow>(
      `select g.id, g.store_id, g.card_type, g.code_hash, g.code_last4, g.initial_balance_cents, g.current_balance_cents,
              g.recipient_name, g.recipient_email, g.status
         from gift_card_ledger l
         join gift_cards g on g.id = l.gift_card_id
        where l.store_id = $1 and l.idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    if (prior[0]) return { card: prior[0], code: "", replayed: true };

    const inserted = await query<GiftCardRow>(
      `insert into gift_cards (
         store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
         recipient_name, recipient_email, status, issued_by
       ) values ($1,$2,$3,$4,$5,$5,$6,$7,'ACTIVE',$8)
       returning id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
                 recipient_name, recipient_email, status`,
      [
        input.storeId,
        input.cardType,
        codeHash,
        last4,
        input.amountCents,
        input.recipientName ?? null,
        input.recipientEmail ?? null,
        input.actor,
      ],
    );
    const card = inserted[0];
    if (!card) throw new Error("Could not issue the gift card.");
    await query(
      `insert into gift_card_ledger (
         store_id, gift_card_id, event_type, delta_cents, balance_after_cents, idempotency_key, actor_sub, note
       ) values ($1,$2,'ISSUE',$3,$3,$4,$5,$6)`,
      [input.storeId, card.id, input.amountCents, input.idempotencyKey, input.actor, "Gift card issued"],
    );
    return { card, code: input.code ? normalizeGiftCardCode(input.code) : formatIssuedCode(code), replayed: false };
  });
}

function formatIssuedCode(normalized: string): string {
  if (normalized.startsWith("CB") && normalized.length === 14) {
    return `CB-${normalized.slice(2, 6)}-${normalized.slice(6, 10)}-${normalized.slice(10, 14)}`;
  }
  return normalized;
}

export async function lookupGiftCard(storeId: string, code: string): Promise<GiftCardRow | null> {
  return sqlOne<GiftCardRow>(
    `select id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
            recipient_name, recipient_email, status
       from gift_cards
      where store_id = $1 and code_hash = $2`,
    [storeId, hashGiftCardCode(storeId, code)],
  );
}

export async function publicGiftCardBalance(storeId: string, code: string) {
  const row = await sqlOne<{ status: string; code_last4: string; current_balance_cents: number }>(
    `select status, code_last4, current_balance_cents
       from app_private.gift_card_public_balance($1, $2)`,
    [storeId, hashGiftCardCode(storeId, code)],
  );
  return row ? publicGiftCardView(row) : null;
}

export async function publicGiftCardBalanceByWebAddress(storeWebAddress: string, code: string) {
  const storeId = await sqlOne<{ id: string | null }>(
    `select app_private.store_id_for_public_web_address($1) as id`,
    [storeWebAddress],
  );
  if (!storeId?.id) return null;
  const row = await sqlOne<{ status: string; current_balance_cents: number }>(
    `select status, current_balance_cents
       from app_private.public_gift_card_balance($1, $2)`,
    [storeWebAddress, hashGiftCardCode(storeId.id, code)],
  );
  return row ? { status: row.status, current_balance_cents: row.current_balance_cents } : null;
}

export async function redeemGiftCard(input: {
  storeId: string;
  code: string;
  amountCents: number;
  actor: string;
  idempotencyKey: string;
  paymentTxId?: string | null;
}): Promise<{ card: GiftCardRow; replayed: boolean }> {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) {
    throw Object.assign(new Error("Redeem amount must be at least 1 cent."), { status: 400 });
  }
  const codeHash = hashGiftCardCode(input.storeId, input.code);
  try {
    return await withTransaction(async (query) => {
      const card = await lockCard(query, input.storeId, codeHash);
      if (!card) throw Object.assign(new Error("Gift card not found."), { status: 404 });
      const prior = await query<{ gift_card_id: string }>(
        `select gift_card_id from gift_card_ledger where store_id = $1 and idempotency_key = $2`,
        [input.storeId, input.idempotencyKey],
      );
      if (prior[0]) {
        const replayed = await query<GiftCardRow>(
          `select id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
                  recipient_name, recipient_email, status
             from gift_cards
            where store_id = $1 and id = $2`,
          [input.storeId, prior[0].gift_card_id],
        );
        return { card: replayed[0] ?? card, replayed: true };
      }
      if (card.status !== "ACTIVE") throw Object.assign(new Error("This gift card cannot be redeemed."), { status: 409 });
      if (card.current_balance_cents < input.amountCents) {
        throw Object.assign(new Error("Gift card balance is too low for that amount."), { status: 409 });
      }
      const next = card.current_balance_cents - input.amountCents;
      const status = next === 0 ? "DEPLETED" : "ACTIVE";
      const updated = await query<GiftCardRow>(
        `update gift_cards
            set current_balance_cents = $3, status = $4, updated_at = now()
          where store_id = $1 and id = $2 and current_balance_cents = $5 and status = 'ACTIVE'
          returning id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
                    recipient_name, recipient_email, status`,
        [input.storeId, card.id, next, status, card.current_balance_cents],
      );
      if (!updated[0]) throw Object.assign(new Error("Gift card balance changed. Try again."), { status: 409 });
      await query(
        `insert into gift_card_ledger (
           store_id, gift_card_id, event_type, delta_cents, balance_after_cents, payment_tx_id, idempotency_key, actor_sub, note
         ) values ($1,$2,'REDEEM',$3,$4,$5,$6,$7,$8)`,
        [input.storeId, card.id, -input.amountCents, next, input.paymentTxId ?? null, input.idempotencyKey, input.actor, "Gift card redeemed"],
      );
      return { card: updated[0], replayed: false };
    });
  } catch (error) {
    if (!isIdempotencyConflict(error)) throw error;
    const replayed = await sqlOne<GiftCardRow>(
      `select g.id, g.store_id, g.card_type, g.code_hash, g.code_last4, g.initial_balance_cents, g.current_balance_cents,
              g.recipient_name, g.recipient_email, g.status
         from gift_card_ledger l
         join gift_cards g on g.id = l.gift_card_id
        where l.store_id = $1 and l.idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    if (replayed) return { card: replayed, replayed: true };
    throw Object.assign(new Error("Could not redeem the gift card."), { status: 409 });
  }
}

function isIdempotencyConflict(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  return code === "23505" || /duplicate key|idempotency_key/i.test(message);
}

export async function reloadGiftCard(input: {
  storeId: string;
  code: string;
  amountCents: number;
  actor: string;
  idempotencyKey: string;
}): Promise<GiftCardRow> {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) {
    throw Object.assign(new Error("Reload amount must be at least 1 cent."), { status: 400 });
  }
  const codeHash = hashGiftCardCode(input.storeId, input.code);
  return withTransaction(async (query) => {
    const prior = await query<{ gift_card_id: string }>(
      `select gift_card_id from gift_card_ledger where store_id = $1 and idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    const card = await lockCard(query, input.storeId, codeHash);
    if (!card) throw Object.assign(new Error("Gift card not found."), { status: 404 });
    if (prior[0]) return card;
    if (card.status === "VOIDED" || card.status === "SUSPENDED") {
      throw Object.assign(new Error("This gift card cannot be reloaded."), { status: 409 });
    }
    const next = card.current_balance_cents + input.amountCents;
    if (next > 100000) throw Object.assign(new Error("Gift card balance cannot exceed $1,000."), { status: 400 });
    const updated = await query<GiftCardRow>(
      `update gift_cards
          set current_balance_cents = $3, status = 'ACTIVE', updated_at = now()
        where store_id = $1 and id = $2
        returning id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
                  recipient_name, recipient_email, status`,
      [input.storeId, card.id, next],
    );
    await query(
      `insert into gift_card_ledger (
         store_id, gift_card_id, event_type, delta_cents, balance_after_cents, idempotency_key, actor_sub, note
       ) values ($1,$2,'RELOAD',$3,$4,$5,$6,$7)`,
      [input.storeId, card.id, input.amountCents, next, input.idempotencyKey, input.actor, "Gift card reloaded"],
    );
    return updated[0]!;
  });
}

export async function voidGiftCard(input: {
  storeId: string;
  code: string;
  actor: string;
  idempotencyKey: string;
}): Promise<GiftCardRow> {
  const codeHash = hashGiftCardCode(input.storeId, input.code);
  return withTransaction(async (query) => {
    const prior = await query<{ gift_card_id: string }>(
      `select gift_card_id from gift_card_ledger where store_id = $1 and idempotency_key = $2`,
      [input.storeId, input.idempotencyKey],
    );
    const card = await lockCard(query, input.storeId, codeHash);
    if (!card) throw Object.assign(new Error("Gift card not found."), { status: 404 });
    if (prior[0] || card.status === "VOIDED") return { ...card, status: "VOIDED", current_balance_cents: 0 };
    if (card.current_balance_cents <= 0) {
      throw Object.assign(new Error("A depleted gift card cannot be voided."), { status: 409 });
    }
    const updated = await query<GiftCardRow>(
      `update gift_cards
          set current_balance_cents = 0, status = 'VOIDED', updated_at = now()
        where store_id = $1 and id = $2
        returning id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
                  recipient_name, recipient_email, status`,
      [input.storeId, card.id],
    );
    await query(
      `insert into gift_card_ledger (
         store_id, gift_card_id, event_type, delta_cents, balance_after_cents, idempotency_key, actor_sub, note
       ) values ($1,$2,'VOID',$3,0,$4,$5,$6)`,
      [input.storeId, card.id, -card.current_balance_cents, input.idempotencyKey, input.actor, "Gift card voided"],
    );
    return updated[0]!;
  });
}

export async function restoreGiftCard(input: {
  storeId: string;
  giftCardId: string;
  amountCents: number;
  actor: string;
  idempotencyKey: string;
  paymentTxId?: string | null;
  query?: SqlQuery;
}): Promise<void> {
  const run = async (query: SqlQuery) => {
    const prior = await query(`select id from gift_card_ledger where store_id = $1 and idempotency_key = $2`, [
      input.storeId,
      input.idempotencyKey,
    ]);
    if (prior[0]) return;
    const rows = await query<GiftCardRow>(
      `select id, store_id, card_type, code_hash, code_last4, initial_balance_cents, current_balance_cents,
              recipient_name, recipient_email, status
         from gift_cards where store_id = $1 and id = $2 for update`,
      [input.storeId, input.giftCardId],
    );
    const card = rows[0];
    if (!card || card.status === "VOIDED") return;
    const next = Math.min(100000, card.current_balance_cents + input.amountCents);
    await query(
      `update gift_cards set current_balance_cents = $3, status = 'ACTIVE', updated_at = now() where store_id = $1 and id = $2`,
      [input.storeId, card.id, next],
    );
    await query(
      `insert into gift_card_ledger (
         store_id, gift_card_id, event_type, delta_cents, balance_after_cents, payment_tx_id, idempotency_key, actor_sub, note
       ) values ($1,$2,'REFUND_RESTORE',$3,$4,$5,$6,$7,$8)`,
      [input.storeId, card.id, input.amountCents, next, input.paymentTxId ?? null, input.idempotencyKey, input.actor, "Gift card refund restore"],
    );
  };
  if (input.query) {
    await run(input.query);
    return;
  }
  await withTransaction(run);
}

export async function giftCardStoredPlaintext(storeId: string, code: string): Promise<boolean> {
  const needle = normalizeGiftCardCode(code);
  const rows = await sql<{ n: string }>(
    `select count(*)::text as n from gift_cards
      where store_id = $1 and (code_hash = $2 or code_last4 = $2 or recipient_name = $2)`,
    [storeId, needle],
  );
  return Number(rows[0]?.n ?? 0) > 0;
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
