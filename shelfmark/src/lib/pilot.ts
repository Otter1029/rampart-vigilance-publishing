// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export const PILOT_OTHER_STORE = "This person already uses CypressBound at another store. Ask them to contact support.";
export const PILOT_NO_SIGNUPS = "New store sign-ups aren't open yet";

export function singleStorePilotOn(): boolean {
  return (process.env.CYPRESSBOUND_SINGLE_STORE_PILOT ?? "").trim().toLowerCase() !== "off";
}

export function belongsToAnotherStore(
  memberships: Array<{ storeId: string }>,
  storeId: string,
): boolean {
  return memberships.some((member) => member.storeId !== storeId);
}
