// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export function DemoCrest({ storeKey, name }: { storeKey: string; name: string }) {
  if (storeKey === "marlowpine-folio") {
    return (
      <svg className="demo-crest" viewBox="0 0 64 64" role="img" aria-label={`${name} emblem`}>
        <rect width="64" height="64" rx="14" fill="#173B2D" stroke="#C59B27" strokeWidth="2" />
        <path d="M32 12 L40 28 H24 Z" fill="#C59B27" />
        <path d="M32 22 L44 40 H20 Z" fill="#F6F2E8" />
        <rect x="29" y="40" width="6" height="10" fill="#C59B27" />
        <rect x="16" y="50" width="32" height="4" rx="1" fill="#F6F2E8" />
      </svg>
    );
  }
  if (storeKey === "briarhollow-commons") {
    return (
      <svg className="demo-crest" viewBox="0 0 64 64" role="img" aria-label={`${name} emblem`}>
        <rect width="64" height="64" rx="14" fill="#173B2D" stroke="#C59B27" strokeWidth="2" />
        <circle cx="32" cy="32" r="16" fill="none" stroke="#C59B27" strokeWidth="2" />
        <path d="M20 36c6-10 18-10 24 0" fill="none" stroke="#F6F2E8" strokeWidth="2" />
        <path d="M24 28c4 3 12 3 16 0" fill="none" stroke="#C59B27" strokeWidth="2" />
        <rect x="26" y="38" width="12" height="8" rx="1" fill="#F6F2E8" />
      </svg>
    );
  }
  return (
    <svg className="demo-crest" viewBox="0 0 64 64" role="img" aria-label={`${name} emblem`}>
      <rect width="64" height="64" rx="14" fill="#173B2D" stroke="#C59B27" strokeWidth="2" />
      <path d="M14 34c10-2 16-10 18-20 2 10 8 18 18 20-8 2-13 8-18 16-5-8-10-14-18-16z" fill="#C59B27" />
      <path d="M24 36h16v12H24z" fill="#F6F2E8" />
      <path d="M32 36v12" stroke="#173B2D" strokeWidth="1.5" />
    </svg>
  );
}

export function MonogramCrest({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "CB";
  return (
    <svg className="demo-crest" viewBox="0 0 64 64" role="img" aria-label={`${name || "Bookstore"} monogram`}>
      <rect width="64" height="64" rx="14" fill="#173B2D" stroke="#C59B27" strokeWidth="2" />
      <text x="32" y="40" textAnchor="middle" fill="#F6F2E8" fontSize="22" fontFamily="Georgia, serif">{initials}</text>
    </svg>
  );
}
