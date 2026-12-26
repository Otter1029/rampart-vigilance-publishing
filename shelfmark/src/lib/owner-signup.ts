// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { randomBytes } from "node:crypto";
import { sql, sqlOne } from "./db";
import { storeWebAddressTaken } from "./onboarding-flagship";
import { PILOT_NO_SIGNUPS, singleStorePilotOn } from "./pilot";
import { clientIp, takePersistedRateLimit } from "./rate-limit";
import {
  hashPassword,
  normalizeEmail,
  passwordLooksValid,
  staffSignInLimit,
  startStaffSession,
} from "./staff-auth";
import { resolveStoreWebAddress } from "./store-web-address";
import { runWithTenant } from "./tenant-context";
import { provisionNewStore } from "./tenant-provision";

export async function signUpStoreOwner(request: Request, input: {
  name: string;
  email: string;
  password: string;
  confirm: string;
  agreed: boolean;
}): Promise<Response> {
  if (singleStorePilotOn()) {
    return Response.json({ error: "CypressBound is in early access for one bookstore at a time. New store sign-ups open soon." }, { status: 403 });
  }
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  if (!name) return Response.json({ error: "Enter your name." }, { status: 400 });
  if (!email.includes("@")) return Response.json({ error: "Enter your email." }, { status: 400 });
  if (!passwordLooksValid(input.password)) {
    return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
  }
  if (input.password !== input.confirm) {
    return Response.json({ error: "The two passwords do not match." }, { status: 400 });
  }
  if (!input.agreed) {
    return Response.json({ error: "Agree to the terms and privacy notice to create an account." }, { status: 400 });
  }

  const ip = clientIp(request);
  const limit = staffSignInLimit();
  const ipOk = await takePersistedRateLimit(`staff-signup-ip:${ip}`, limit, Date.now(), 15 * 60_000);
  const emailOk = await takePersistedRateLimit(`staff-signup-email:${email}`, limit, Date.now(), 15 * 60_000);
  if (!ipOk || !emailOk) {
    return Response.json({ error: "Too many tries. Wait a few minutes and try again." }, { status: 429 });
  }

  const userSub = `staff:${randomBytes(12).toString("hex")}`;
  const claimed = await sqlOne<{ id: string; created: boolean; user_sub: string }>(
    `select id, created, user_sub from app_private.staff_claim_invite_account($1, $2, $3)`,
    [email, userSub, name],
  );
  if (!claimed?.created) {
    return Response.json({ error: "That email already has an account. Sign in instead." }, { status: 409 });
  }

  const resolved = await resolveStoreWebAddress({
    displayName: `${name} bookstore`,
    requested: "",
    isTaken: storeWebAddressTaken,
  });
  if ("error" in resolved) return Response.json({ error: resolved.error }, { status: resolved.status });

  await sql(`select app_private.staff_set_password($1::uuid, $2)`, [claimed.id, await hashPassword(input.password)]);

  try {
    const provisioned = await provisionNewStore({
      userSub: claimed.user_sub,
      displayName: `${name} bookstore`,
      slug: resolved.slug,
      address: "Address to be added",
      sampleCatalog: false,
    });
    await runWithTenant({ userSub: claimed.user_sub, storeId: provisioned.store.id, role: "OWNER" }, async () => {
      await sql(
        `insert into store_setup_progress (store_id, current_step, completed_steps)
         values ($1, 2, ARRAY[1])
         on conflict (store_id) do update set current_step = 2, completed_steps = ARRAY[1], finished_at = null, updated_at = now()`,
        [provisioned.store.id],
      );
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === PILOT_NO_SIGNUPS) {
      return Response.json({ error: "CypressBound is in early access for one bookstore at a time. New store sign-ups open soon." }, { status: 403 });
    }
    return Response.json({ error: "Could not open the new store." }, { status: 500 });
  }

  return startStaffSession(request, claimed.id, { ok: true, next: "/setup" });
}
