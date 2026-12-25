// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const DEFAULT_FLAGSHIP_OWNER_EMAILS = [
  "aarontapley86@gmail.com",
  "aaron@rampartvigilance.com",
  "aaron@cypressbound.com",
  "aaron@theprintedpage-ingram.com",
  "aaron@rampartvigilancepublishing.com",
  "kerri@rampartvigilance.com",
  "kerri@theprintedpage-ingram.com",
  "kerri@cypressbound.com",
  "kerri@rampartvigilancepublishing.com",
  "kerriannepeacock@gmail.com",
  "info@theprintedpage-ingram.com",
  "thursday7854@aol.com",
];

export type FlagshipClaimIdentity = {
  email?: string | null;
  kind?: string | null;
  appVisibility?: string | null;
  teamRole?: string | null;
};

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

export function signedInEmail(email: string | null | undefined): string {
  return (email ?? "").trim();
}

export function canIdentityClaimFlagship(
  identity: FlagshipClaimIdentity,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (canClaimFlagship(identity.email, env)) return true;
  if (identity.kind !== "person") return false;
  if (identity.appVisibility === "private") return true;
  return identity.appVisibility === "team" && identity.teamRole === "admin";
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
