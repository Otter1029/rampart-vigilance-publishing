// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sqlOne, type SqlQuery } from "./db";

export type FlagshipStoreStatus = {
  flagship_exists: boolean;
  member_count: string | number;
};

export type FlagshipClaimResult = "ok" | "not_configured" | "already_claimed" | "already_member";

export async function flagshipStoreStatus(): Promise<FlagshipStoreStatus | null> {
  return sqlOne<FlagshipStoreStatus>(
    `select flagship_exists, member_count
       from app_private.flagship_store_status()`,
  );
}

export function flagshipIsOpen(status: FlagshipStoreStatus | null): boolean {
  return Number(status?.member_count ?? 0) === 0;
}

export async function claimFlagshipStore(
  query: SqlQuery,
  userSub: string,
  displayName: string | null,
): Promise<FlagshipClaimResult> {
  const row = (
    await query<{ result: FlagshipClaimResult }>(
      `select app_private.claim_flagship_store($1, $2) as result`,
      [userSub, displayName],
    )
  )[0];
  return row?.result ?? "not_configured";
}

export async function storeWebAddressTaken(slug: string): Promise<boolean> {
  const row = await sqlOne<{ taken: boolean }>(
    `select app_private.store_web_address_taken($1) as taken`,
    [slug],
  );
  return Boolean(row?.taken);
}
