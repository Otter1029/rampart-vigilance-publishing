// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

type CapacitorLike = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
};

function capacitorRef(): CapacitorLike | null {
  if (typeof window === "undefined") return null;
  const cap = (window as Window & { Capacitor?: CapacitorLike }).Capacitor;
  return cap ?? null;
}

export function isNativeShell(): boolean {
  const cap = capacitorRef();
  if (!cap) return false;
  if (typeof cap.isNativePlatform === "function") return cap.isNativePlatform();
  const platform = typeof cap.getPlatform === "function" ? cap.getPlatform() : "";
  return platform === "ios" || platform === "android";
}

export function nativeShellPlatform(): "web" | "ios" | "android" {
  if (!isNativeShell()) return "web";
  const platform = capacitorRef()?.getPlatform?.() ?? "";
  if (platform === "ios" || platform === "android") return platform;
  return "ios";
}

export const NATIVE_BILLING_NOTICE =
  "Plan changes stay on the web at cypressbound.com. The phone app is a companion for in-store book sales.";
