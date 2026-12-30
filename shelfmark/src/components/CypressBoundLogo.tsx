// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { BRAND } from "@/lib/brand";

export function CypressBoundLogo({
  variant = "dark",
  showWordmark = true,
}: {
  variant?: "dark" | "light";
  showWordmark?: boolean;
}) {
  const ink = variant === "light" ? "#F6F2E8" : "#173B2D";
  const gold = "#C59B27";
  const page = variant === "light" ? "#F6F2E8" : "#173B2D";
  return (
    <span className={`cb-logo cb-logo-${variant}`}>
      <svg className="cb-logo-mark" viewBox="0 0 64 64" role="img" aria-label={showWordmark ? undefined : BRAND.displayName} aria-hidden={showWordmark ? true : undefined}>
        <rect width="64" height="64" rx="14" fill={variant === "light" ? "#173B2D" : "#F6F2E8"} stroke={gold} strokeWidth="2" />
        <path d="M14 40.5c6.2-2.2 11.2-2.4 18-0.4 6.8-2 11.8-1.8 18 0.4v8.2c-6.4-2.1-11.4-2.2-18-0.2-6.6-2-11.6-1.9-18 0.2z" fill={page} />
        <path d="M32 40.2V18.5" stroke={gold} strokeWidth="2.2" strokeLinecap="round" />
        <path d="M32 22.5c-4.8-1.2-8.2-4.4-9.4-8.6 4.6 0.6 8.2 3.2 9.4 7.2z" fill={gold} />
        <path d="M32 22.5c4.8-1.2 8.2-4.4 9.4-8.6-4.6 0.6-8.2 3.2-9.4 7.2z" fill={gold} />
        <path d="M32 29.2c-5.4-0.8-9.4-3.8-11.2-8.2 5.2 0.4 9.4 3.2 11.2 7.4z" fill={ink} />
        <path d="M32 29.2c5.4-0.8 9.4-3.8 11.2-8.2-5.2 0.4-9.4 3.2-11.2 7.4z" fill={ink} />
        <path d="M32 35.6c-5.8-0.4-10.2-3.2-12.4-7.6 5.6 0.2 10.2 2.8 12.4 6.8z" fill={gold} />
        <path d="M32 35.6c5.8-0.4 10.2-3.2 12.4-7.6-5.6 0.2-10.2 2.8-12.4 6.8z" fill={gold} />
      </svg>
      {showWordmark ? <strong className="cb-logo-word">{BRAND.displayName}</strong> : null}
    </span>
  );
}
