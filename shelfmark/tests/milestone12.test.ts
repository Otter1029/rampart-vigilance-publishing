// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { formatEscPosDrawerKick, formatEscPosReceipt, escPosContainsInit } from "../src/lib/escpos";
import { hashGiftCardCode } from "../src/lib/gift-cards";
import { mobileHardwareBridge } from "../src/lib/mobile-bridge";
import { isNativeShell } from "../src/lib/native-shell";
import { signCloverPayload } from "../src/lib/payments/clover-adapter";
import { hashStaffPin, verifyStaffPinHash } from "../src/lib/staff-pins";
import { ensureStoreReady } from "../src/lib/seed";
import { sql, sqlOne } from "../src/lib/db";
import { clearTenantContext, runWithTenant } from "../src/lib/tenant-context";

function originHeaders(extra: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:43123",
    host: "127.0.0.1:43123",
    "x-cypressbound-csrf": "cypressbound",
    ...extra,
  };
}

async function resetRole() {
  await sql(`reset role`).catch(() => undefined);
}

async function asAppRole<T>(fn: () => Promise<T>): Promise<T> {
  await sql(`set role cypressbound_app`);
  try {
    const role = await sqlOne<{ current_user: string }>(`select current_user`);
    expect(role?.current_user).toBe("cypressbound_app");
    return await fn();
  } finally {
    await resetRole();
  }
}

async function ensureDevOwner() {
  await ensureStoreReady();
  clearTenantContext();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where slug = 'the-printed-page-ingram'`);
  expect(flagship).toBeTruthy();
  const member = await sqlOne(`select id from store_memberships where user_sub = $1 and store_id = $2`, ["user:dev", flagship!.id]);
  if (!member) {
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name) values ($1,$2,'OWNER',$3)`,
      ["user:dev", flagship!.id, "Dev Viewer"],
    );
  }
  return flagship!;
}

afterEach(async () => {
  clearTenantContext();
  await resetRole();
  await ensureStoreReady();
  const flagship = await sqlOne<{ id: string }>(`select id from stores where is_flagship = true`);
  if (!flagship) return;
  await sql(`update store_memberships set role = 'OWNER' where user_sub = 'user:dev' and store_id = $1`, [flagship.id]);
  await sql(`delete from store_staff_pins where store_id = $1`, [flagship.id]);
  await sql(`delete from store_clover_devices where store_id = $1`, [flagship.id]);
  await sql(`delete from store_clover_merchants where store_id = $1`, [flagship.id]);
  delete process.env.CLOVER_WEBHOOK_SECRET;
});

describe("milestone 12 mobile companion, Clover, and staff PINs", () => {
  it("forces row security on M12 tables and keeps SECURITY DEFINER helpers least-privilege", async () => {
    await ensureDevOwner();
    const forced = await sql<{ relname: string; relforcerowsecurity: boolean; relrowsecurity: boolean }>(
      `select c.relname, c.relforcerowsecurity, c.relrowsecurity
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('store_clover_devices','clover_webhook_events','store_staff_pins')`,
    );
    expect(forced).toHaveLength(3);
    expect(forced.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true);

    const helpers = await sql<{ proname: string; prosecdef: boolean }>(
      `select p.proname, p.prosecdef
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app_private'
          and p.proname in ('public_gift_card_balance','claim_clover_webhook_event','stripe_connect_payment_target')`,
    );
    expect(helpers.every((row) => row.prosecdef)).toBe(true);
    expect(await sqlOne<{ ok: boolean }>(
      `select has_function_privilege('cypressbound_app', 'app_private.public_gift_card_balance(text,text)', 'execute') as ok`,
    )).toEqual({ ok: true });
    expect(await sqlOne<{ ok: boolean }>(
      `select has_function_privilege('cypressbound_app', 'app_private.stripe_connect_payment_target(text)', 'execute') as ok`,
    )).toEqual({ ok: true });
    const publicGrant = await sqlOne<{ n: string }>(
      `select count(*)::text as n
         from information_schema.routine_privileges
        where routine_schema = 'app_private'
          and routine_name in ('public_gift_card_balance','stripe_connect_payment_target','claim_clover_webhook_event')
          and grantee = 'PUBLIC'`,
    );
    expect(Number(publicGrant?.n ?? 0)).toBe(0);
  });

  it("pairs a Clover device, sells, refunds, pings, and replays webhooks under cypressbound_app", async () => {
    const flagship = await ensureDevOwner();
    const { PUT: saveDevice, POST: pingDevice, GET: listDevices } = await import("../src/app/api/v1/staff/payments/clover/route");
    const { POST: checkout } = await import("../src/app/api/v1/staff/payments/checkout/route");
    const { POST: refund } = await import("../src/app/api/v1/staff/payments/[id]/refund/route");
    const { POST: cloverWebhook } = await import("../src/app/api/v1/webhooks/clover/route");

    await asAppRole(async () => {
      const saved = await saveDevice(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover?store=the-printed-page-ingram", {
        method: "PUT",
        headers: originHeaders(),
        body: JSON.stringify({
          device_label: "Counter display",
          merchant_id: "MID-INGRAM",
          device_serial: "Clover-SN-1",
          api_token: "clv_test_token_9876",
          environment: "SANDBOX",
        }),
      }));
      expect(saved.status).toBe(200);
      const savedBody = await saved.json() as { device: { token_hint: string; token_ciphertext?: string } };
      expect(savedBody.device.token_hint).toBe("9876");
      expect(JSON.stringify(savedBody)).not.toContain("clv_test_token_9876");
      expect(savedBody.device.token_ciphertext).toBeUndefined();

      const listed = await listDevices(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover?store=the-printed-page-ingram"));
      expect(listed.status).toBe(200);
      expect(JSON.stringify(await listed.json())).not.toContain("clv_test_token_9876");

      const ping = await pingDevice(new Request("http://127.0.0.1:43123/api/v1/staff/payments/clover?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({ action: "ping" }),
      }));
      expect(ping.status).toBe(200);

      const sale = await checkout(new Request("http://127.0.0.1:43123/api/v1/staff/payments/checkout?store=the-printed-page-ingram", {
        method: "POST",
        headers: originHeaders(),
        body: JSON.stringify({
          idempotency_key: "m12-clover-sale",
          subtotal_cents: 1800,
          tax_cents: 149,
          items: [{ title: "Counter sale", qty: 1, unit_price_cents: 1800 }],
          tenders: [{ provider: "CLOVER_REST_PAY", amount_cents: 1949 }],
        }),
      }));
      expect(sale.status).toBe(200);
      const saleBody = await sale.json() as { transactions: Array<{ id: string; provider_payment_id: string }> };

      const refunded = await refund(
        new Request(`http://127.0.0.1:43123/api/v1/staff/payments/${saleBody.transactions[0]!.id}/refund?store=the-printed-page-ingram`, {
          method: "POST",
          headers: originHeaders(),
          body: JSON.stringify({ amount_cents: 1949, idempotency_key: "m12-clover-refund" }),
        }),
        { params: Promise.resolve({ id: saleBody.transactions[0]!.id }) },
      );
      expect(refunded.status).toBe(200);
    });

    process.env.CLOVER_WEBHOOK_SECRET = "clover_whsec_m12";
    await sql(
      `update payment_transactions set status = 'PENDING', settled_at = null
        where store_id = $1 and provider = 'CLOVER_REST_PAY' and idempotency_key like 'm12-clover-sale%'`,
      [flagship.id],
    );
    const payment = await sqlOne<{ provider_payment_id: string }>(
      `select provider_payment_id from payment_transactions where store_id = $1 and idempotency_key like 'm12-clover-sale%'`,
      [flagship.id],
    );
    const payload = JSON.stringify({
      id: "evt_clover_m12",
      type: "PAYMENT",
      merchantId: "MID-INGRAM",
      objectId: payment?.provider_payment_id,
    });
    const signature = signCloverPayload("clover_whsec_m12", payload);
    const bad = await cloverWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
      method: "POST",
      headers: { "content-type": "application/json", "x-clover-signature": "deadbeef" },
      body: payload,
    }));
    expect(bad.status).toBe(403);

    await asAppRole(async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => cloverWebhook(new Request("http://127.0.0.1:43123/api/v1/webhooks/clover", {
        method: "POST",
        headers: { "content-type": "application/json", "x-clover-signature": signature },
        body: payload,
      }))));
      const bodies = await Promise.all(results.map(async (response) => {
        expect(response.status).toBe(200);
        return response.json() as Promise<{ already_processed: boolean }>;
      }));
      expect(bodies.filter((row) => row.already_processed === false)).toHaveLength(1);
      expect(bodies.filter((row) => row.already_processed === true)).toHaveLength(5);
    });
  });

  it("hashes staff PINs, locks after five failures, and isolates tenants", async () => {
    const flagship = await ensureDevOwner();
    const hashed = await hashStaffPin("2468");
    expect(hashed.startsWith("scrypt$")).toBe(true);
    expect(await verifyStaffPinHash("2468", hashed)).toBe(true);
    expect(await verifyStaffPinHash("0000", hashed)).toBe(false);

    const { PUT: savePin } = await import("../src/app/api/v1/staff/pins/route");
    const { POST: verifyPin } = await import("../src/app/api/v1/staff/pins/verify/route");

    const other = await sqlOne<{ id: string }>(
      `insert into stores (slug, display_name, legal_entity_name, address)
       values ('m12-other-books','Other Books','Other Books','1 Main')
       on conflict (slug) do update set display_name = excluded.display_name
       returning id`,
    );
    await sql(
      `insert into store_memberships (user_sub, store_id, role, display_name)
       values ('user:other',$1,'OWNER','Other Owner')
       on conflict (user_sub, store_id) do nothing`,
      [other!.id],
    );

    await asAppRole(async () => {
      const saved = await savePin(new Request("http://127.0.0.1:43123/api/v1/staff/pins?store=the-printed-page-ingram", {
        method: "PUT",
        headers: originHeaders(),
        body: JSON.stringify({ user_sub: "user:dev", display_name: "Dev Viewer", pin: "2468" }),
      }));
      expect(saved.status).toBe(200);

      let deviceCookie = "";
      const pinHeaders = () => originHeaders(deviceCookie ? { cookie: deviceCookie } : {});
      const rememberDevice = (response: Response) => {
        const raw = response.headers.getSetCookie?.() ?? [];
        const device = raw.find((value) => value.startsWith("cypressbound_pin_device="));
        if (device) deviceCookie = device.split(";")[0] ?? deviceCookie;
      };
      const ok = await verifyPin(new Request("http://127.0.0.1:43123/api/v1/staff/pins/verify?store=the-printed-page-ingram", {
        method: "POST",
        headers: pinHeaders(),
        body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
      }));
      rememberDevice(ok);
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ ok: true, session_unchanged: true });

      for (let i = 0; i < 5; i += 1) {
        const failed = await verifyPin(new Request("http://127.0.0.1:43123/api/v1/staff/pins/verify?store=the-printed-page-ingram", {
          method: "POST",
          headers: pinHeaders(),
          body: JSON.stringify({ user_sub: "user:dev", pin: "0000" }),
        }));
        rememberDevice(failed);
        expect([403, 423]).toContain(failed.status);
      }
      const locked = await verifyPin(new Request("http://127.0.0.1:43123/api/v1/staff/pins/verify?store=the-printed-page-ingram", {
        method: "POST",
        headers: pinHeaders(),
        body: JSON.stringify({ user_sub: "user:dev", pin: "2468" }),
      }));
      expect(locked.status).toBe(423);
    });

    const isolated = await runWithTenant(
      { userSub: "user:other", storeId: other!.id, role: "OWNER" },
      async () => sql<{ user_sub: string }>(`select user_sub from store_staff_pins`),
    );
    expect(isolated).toHaveLength(0);
    const flagshipPins = await runWithTenant(
      { userSub: "user:dev", storeId: flagship.id, role: "OWNER" },
      async () => sql<{ user_sub: string }>(`select user_sub from store_staff_pins`),
    );
    expect(flagshipPins.some((row) => row.user_sub === "user:dev")).toBe(true);
  });

  it("looks up a public gift-card balance under cypressbound_app without leaking codes", async () => {
    const flagship = await ensureDevOwner();
    const { POST: issue } = await import("../src/app/api/v1/staff/gift-cards/route");
    const issued = await issue(new Request("http://127.0.0.1:43123/api/v1/staff/gift-cards?store=the-printed-page-ingram", {
      method: "POST",
      headers: originHeaders(),
      body: JSON.stringify({ card_type: "DIGITAL", amount_cents: 2500, idempotency_key: "m12-gift-issue" }),
    }));
    expect(issued.status).toBe(200);
    const code = (await issued.json() as { code: string }).code;
    const { POST: publicBalance } = await import("../src/app/api/public/gift-cards/balance/route");

    await asAppRole(async () => {
      const hidden = await sql<{ id: string }>(`select id from gift_cards`);
      expect(hidden).toHaveLength(0);
      const looked = await publicBalance(new Request("http://127.0.0.1:43123/api/public/gift-cards/balance", {
        method: "POST",
        headers: { "content-type": "application/json", "x-cypressbound-csrf": "cypressbound" },
        body: JSON.stringify({ store_web_address: "the-printed-page-ingram", code }),
      }));
      expect(looked.status).toBe(200);
      const body = await looked.json() as { gift_card: { status: string; current_balance_cents: number; code?: string } };
      expect(body.gift_card.status).toBe("ACTIVE");
      expect(body.gift_card.current_balance_cents).toBe(2500);
      expect(JSON.stringify(body)).not.toContain(code);
      expect(body.gift_card.code).toBeUndefined();
    });

    const hash = hashGiftCardCode(flagship.id, code);
    const definer = await sqlOne<{ status: string; current_balance_cents: number }>(
      `select status, current_balance_cents from app_private.public_gift_card_balance($1, $2)`,
      ["the-printed-page-ingram", hash],
    );
    expect(definer?.current_balance_cents).toBe(2500);
  });

  it("formats ESC/POS receipts and keeps the web hardware bridge safe", async () => {
    const bytes = formatEscPosReceipt({
      storeName: "The Printed Page",
      address: "610 Highway 39, Unit B, Ingram, TX 78025",
      orderRef: "SALE-M12",
      lines: [{ text: "Used paperback", bold: true }],
      totalLabel: "$12.00",
    });
    expect(escPosContainsInit(bytes)).toBe(true);
    expect(Buffer.from(bytes).includes(Buffer.from("The Printed Page"))).toBe(true);
    expect(formatEscPosDrawerKick()[0]).toBe(0x1b);
    expect(isNativeShell()).toBe(false);
    expect(mobileHardwareBridge.runtimeLabel()).toBe("Web");
    const tap = await mobileHardwareBridge.discoverTapToPay();
    expect(tap.available).toBe(false);
    const printed = await mobileHardwareBridge.printReceipt({
      storeName: "The Printed Page",
      orderRef: "SALE-M12",
      lines: [{ text: "Test" }],
    });
    expect(printed.mode).toBe("browser");
    await expect(mobileHardwareBridge.cancelTapToPay()).resolves.toBeUndefined();
    await expect(mobileHardwareBridge.openCashDrawer()).resolves.toEqual({ mode: "browser" });
  });

  it("keeps native companion billing free of in-app digital subscription purchases", async () => {
    const config = await readFile("mobile/capacitor.config.ts", "utf8");
    expect(config).toContain("com.cypressbound.app");
    expect(config).toContain("CypressBound");
    const billing = await readFile("src/components/m9/PlanBillingScreen.tsx", "utf8");
    const hardware = await readFile("src/components/m12/MobileHardwareSettingsCard.tsx", "utf8");
    const clover = await readFile("src/components/m12/CloverPayDisplayCard.tsx", "utf8");
    const clerk = await readFile("src/components/m12/ClerkSwitchModal.tsx", "utf8");
    const native = await readFile("src/lib/native-shell.ts", "utf8");
    expect(native).toContain("isNativeShell");
    expect(billing).toContain("isNativeShell");
    expect(billing).not.toMatch(/Upgrade now|Buy plan|Subscribe in app|Start subscription/i);
    expect(hardware).toContain("/api/v1/account/delete");
    expect(hardware).toContain("/account-deletion");
    const checkout = await readFile("src/components/m11/CounterCheckout.tsx", "utf8");
    expect(checkout).toContain("Clover Terminal");
    expect(checkout).toContain("Tap to Pay (Mobile)");
    const ui = `${hardware}\n${clover}\n${clerk}\n${checkout}\n${billing}`;
    expect(ui).not.toMatch(/\bslug\b/);
    expect(ui).not.toMatch(/\bOIDC\b/);
    expect(ui).not.toMatch(/\bRLS\b/);
    expect(checkout).toContain("tender recorded");
    expect(billing).toContain("Store isolation");
  });
});
