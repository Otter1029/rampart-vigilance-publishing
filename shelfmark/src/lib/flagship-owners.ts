// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const DEFAULT_FLAGSHIP_OWNER_EMAILS = [
  "aaron@rampartvigilance.com",
  "kerriannepeacock@gmail.com",
  "info@theprintedpage-ingram.com",
];

export function flagshipOwnerEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const extra = (env.FLAGSHIP_OWNER_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_FLAGSHIP_OWNER_EMAILS, ...extra]);
}

export function canClaimFlagship(email: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  return normalized.includes("@") && flagshipOwnerEmails(env).has(normalized);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
