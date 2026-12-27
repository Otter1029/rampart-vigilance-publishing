// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { CypressBoundLogo } from "@/components/CypressBoundLogo";

export function PoweredByPill({ href, show }: { href: string; show: boolean }) {
  if (!show) return null;
  return (
    <a className="powered-pill" href={href} target="_blank" rel="noopener noreferrer">
      <CypressBoundLogo variant="dark" showWordmark={false} />
      <span>Powered by CypressBound</span>
    </a>
  );
}
