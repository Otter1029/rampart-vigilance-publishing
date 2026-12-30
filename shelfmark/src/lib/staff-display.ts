// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
const DEV_PLACEHOLDER_NAME = "dev viewer";

export function usableStaffName(value: string | null | undefined): string {
  const name = (value ?? "").trim();
  if (!name) return "";
  if (name.toLowerCase() === DEV_PLACEHOLDER_NAME) return "";
  return name;
}

export function staffDisplayName(savedName: string | null | undefined, email: string | null | undefined): string {
  return usableStaffName(savedName) || (email ?? "").trim() || "Staff member";
}

export function showTurnOffAccess(member: {
  user_sub: string;
  role: string;
  status: string;
  signed_in?: boolean;
}, signedInSub = ""): boolean {
  if (member.status === "DISABLED") return false;
  const ownOwnerRow = member.role === "OWNER" && (Boolean(member.signed_in) || (signedInSub !== "" && member.user_sub === signedInSub));
  if (ownOwnerRow) return false;
  return member.role !== "OWNER";
}
