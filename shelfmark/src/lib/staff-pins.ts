// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { sql, sqlOne } from "./db";

const scrypt = promisify(scryptCb);

export type StaffPinPublic = {
  user_sub: string;
  display_name: string;
  role: string;
  active: boolean;
  locked: boolean;
};

export function normalizeStaffPin(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function staffPinLooksValid(pin: string): boolean {
  return /^[0-9]{4,6}$/.test(pin);
}

export async function hashStaffPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(pin, salt, 32)) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyStaffPinHash(pin: string, stored: string | null): Promise<boolean> {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, saltText, hashText] = stored.split("$");
  if (!saltText || !hashText) return false;
  const derived = (await scrypt(pin, Buffer.from(saltText, "base64url"), 32)) as Buffer;
  const expected = Buffer.from(hashText, "base64url");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function staffPinDeviceKey(request: Request, userSub: string): string {
  const cookie = request.headers.get("cookie") ?? "";
  const staff = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("cypressbound_staff=")) ?? "";
  const material = staff || `${userSub}|${request.headers.get("user-agent") || "local"}`;
  return createHash("sha256").update(material).digest("hex");
}

export async function listStaffPins(storeId: string): Promise<StaffPinPublic[]> {
  const rows = await sql<{
    user_sub: string;
    display_name: string;
    role: string;
    active: boolean;
    locked_until: string | null;
    device_locked: boolean;
  }>(
    `select p.user_sub, p.display_name, p.role, p.active, p.locked_until::text,
            exists (
              select 1 from staff_pin_device_locks d
               where d.store_id = p.store_id
                 and d.user_sub = p.user_sub
                 and d.locked_until is not null
                 and d.locked_until > now()
            ) as device_locked
       from store_staff_pins p
      where p.store_id = $1
      order by p.display_name`,
    [storeId],
  );
  const now = Date.now();
  return rows.map((row) => ({
    user_sub: row.user_sub,
    display_name: row.display_name,
    role: row.role,
    active: row.active,
    locked: Boolean(row.device_locked || (row.locked_until && Date.parse(row.locked_until) > now)),
  }));
}

export async function saveStaffPin(input: {
  storeId: string;
  userSub: string;
  displayName: string;
  role: string;
  pin: string;
}): Promise<StaffPinPublic> {
  const pin = normalizeStaffPin(input.pin);
  if (!staffPinLooksValid(pin)) {
    throw Object.assign(new Error("Staff PIN must be 4 to 6 digits."), { status: 400 });
  }
  const member = await sqlOne<{ role: string; display_name: string | null; access_status: string }>(
    `select role, display_name, coalesce(access_status, 'ACTIVE') as access_status
       from store_memberships where store_id = $1 and user_sub = $2`,
    [input.storeId, input.userSub],
  );
  if (!member) throw Object.assign(new Error("That person is not on this store team."), { status: 404 });
  if (member.access_status !== "ACTIVE") {
    throw Object.assign(new Error("That person does not have active access to this store."), { status: 400 });
  }
  const pinHash = await hashStaffPin(pin);
  await sql(
    `insert into store_staff_pins (store_id, user_sub, display_name, role, pin_hash, failed_attempts, locked_until, active, updated_at)
     values ($1,$2,$3,$4,$5,0,null,true, now())
     on conflict (store_id, user_sub) do update set
       display_name = excluded.display_name,
       role = excluded.role,
       pin_hash = excluded.pin_hash,
       failed_attempts = 0,
       locked_until = null,
       active = true,
       updated_at = now()`,
    [input.storeId, input.userSub, input.displayName || member.display_name || "Staff", member.role, pinHash],
  );
  return {
    user_sub: input.userSub,
    display_name: input.displayName || member.display_name || "Staff",
    role: member.role,
    active: true,
    locked: false,
  };
}

export async function clearStaffPinLockout(userSub: string): Promise<void> {
  await sql(`select app_private.clear_staff_pin_lockout($1)`, [userSub]);
}

export async function verifyStaffQuickSwitch(input: {
  storeId: string;
  userSub: string;
  pin: string;
  deviceKey: string;
}): Promise<{ ok: true; display_name: string; role: string; user_sub: string } | { ok: false; status: number; error: string }> {
  const pin = normalizeStaffPin(input.pin);
  if (!staffPinLooksValid(pin)) {
    return { ok: false, status: 400, error: "Enter a 4 to 6 digit staff PIN." };
  }
  const member = await sqlOne<{ access_status: string }>(
    `select coalesce(access_status, 'ACTIVE') as access_status
       from store_memberships where store_id = $1 and user_sub = $2`,
    [input.storeId, input.userSub],
  );
  if (!member || member.access_status !== "ACTIVE") {
    return { ok: false, status: 404, error: "No staff PIN is set for that clerk." };
  }
  const row = await sqlOne<{ pin_hash: string; locked_until: string | null; active: boolean }>(
    `select pin_hash, locked_until::text, active
       from store_staff_pins
      where store_id = $1 and user_sub = $2`,
    [input.storeId, input.userSub],
  );
  if (!row?.active) return { ok: false, status: 404, error: "No staff PIN is set for that clerk." };
  const device = await sqlOne<{ locked_until: string | null }>(
    `select locked_until::text from staff_pin_device_locks
      where store_id = $1 and user_sub = $2 and device_key = $3`,
    [input.storeId, input.userSub, input.deviceKey],
  );
  if ((row.locked_until && Date.parse(row.locked_until) > Date.now()) || (device?.locked_until && Date.parse(device.locked_until) > Date.now())) {
    return { ok: false, status: 423, error: "This staff PIN is locked for 15 minutes after too many tries." };
  }
  const matched = await verifyStaffPinHash(pin, row.pin_hash);
  const attempt = await sqlOne<{
    locked: boolean;
    failed_attempts: number;
    display_name: string;
    role: string;
  }>(
    `select locked, failed_attempts, display_name, role
       from app_private.record_staff_pin_attempt($1, $2, $3)`,
    [input.userSub, matched, input.deviceKey],
  );
  if (!matched) {
    if (attempt?.locked) {
      return { ok: false, status: 423, error: "This staff PIN is locked for 15 minutes after too many tries." };
    }
    return { ok: false, status: 403, error: "That staff PIN did not match." };
  }
  return {
    ok: true,
    display_name: attempt?.display_name || "Staff",
    role: attempt?.role || "CLERK",
    user_sub: input.userSub,
  };
}
