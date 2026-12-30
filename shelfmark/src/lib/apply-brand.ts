// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
export type BrandPaint = {
  primary: string;
  accent: string;
  surface: string;
  ink: string;
};

export function applyBrandVars(brand: BrandPaint): void {
  const root = document.documentElement;
  root.style.setProperty("--cb-brand-primary", brand.primary);
  root.style.setProperty("--cb-brand-accent", brand.accent);
  root.style.setProperty("--cb-brand-surface", brand.surface);
  root.style.setProperty("--cb-brand-ink", brand.ink);
  root.style.setProperty("--forest", brand.primary);
  root.style.setProperty("--gold", brand.accent);
  root.style.setProperty("--paper", brand.surface);
  root.style.setProperty("--ink", brand.ink);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
