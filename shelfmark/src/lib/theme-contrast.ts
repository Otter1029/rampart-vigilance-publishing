// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function isHexColor(value: string): boolean {
  return HEX.test(value.trim());
}

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const raw = hex.trim().replace("#", "");
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function buttonTextColor(primaryHex: string, inkHex: string): string {
  const white = contrastRatio("#FFFFFF", primaryHex);
  const ink = contrastRatio(inkHex, primaryHex);
  return white >= ink ? "#FFFFFF" : inkHex;
}

export type ContrastReport = {
  inkOnSurface: number;
  buttonOnPrimary: number;
  buttonText: string;
  passes: boolean;
};

export function evaluateThemeContrast(input: {
  primary_hex: string;
  surface_hex: string;
  ink_hex: string;
}): ContrastReport {
  const buttonText = buttonTextColor(input.primary_hex, input.ink_hex);
  const inkOnSurface = contrastRatio(input.ink_hex, input.surface_hex);
  const buttonOnPrimary = contrastRatio(buttonText, input.primary_hex);
  return {
    inkOnSurface,
    buttonOnPrimary,
    buttonText,
    passes: inkOnSurface >= 4.5 && buttonOnPrimary >= 4.5,
  };
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
