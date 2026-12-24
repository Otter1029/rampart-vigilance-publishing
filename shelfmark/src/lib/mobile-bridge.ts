// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { formatEscPosDrawerKick, formatEscPosReceipt, type EscPosReceiptPayload } from "./escpos";
import { csrfFetch } from "./csrf-fetch";
import { isNativeShell, nativeShellPlatform } from "./native-shell";

export type TapToPayDiscovery = {
  available: boolean;
  platform: "web" | "ios" | "android";
  reason?: string;
};

export type TapToPayCollectInput = {
  amountCents: number;
  connectionToken: string;
  storeQuery?: string;
};

export type TapToPayCollectResult = {
  ok: boolean;
  providerPaymentId?: string;
  sandbox: true;
  liveCharges: false;
  fallback: "native" | "web";
  error?: string;
};

type HardwarePlugin = {
  printReceipt?: (payload: { bytes: number[] }) => Promise<void>;
  openCashDrawer?: (payload: { bytes: number[] }) => Promise<void>;
  discoverTapToPay?: () => Promise<{ available?: boolean }>;
  collectTapToPayPayment?: (input: { amountCents: number; connectionToken: string }) => Promise<{ providerPaymentId?: string }>;
  cancelTapToPay?: () => Promise<void>;
};

function hardwarePlugin(): HardwarePlugin | null {
  if (typeof window === "undefined") return null;
  const plugins = (window as Window & { Capacitor?: { Plugins?: Record<string, HardwarePlugin> } }).Capacitor?.Plugins;
  return plugins?.CypressBoundHardware ?? plugins?.StripeTerminal ?? null;
}

async function fetchConnectionToken(storeQuery = ""): Promise<string> {
  const suffix = storeQuery ? `?${storeQuery}` : "";
  const response = await csrfFetch(`/api/v1/staff/payments/terminal/connection-token${suffix}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const data = (await response.json().catch(() => ({}))) as { connection_token?: { secret?: string }; error?: string };
  if (!response.ok || !data.connection_token?.secret) {
    throw new Error(data.error || "Could not start Tap to Pay.");
  }
  return data.connection_token.secret;
}

export class MobileHardwareBridge {
  isNative(): boolean {
    return isNativeShell();
  }

  runtimeLabel(): string {
    const platform = nativeShellPlatform();
    if (platform === "ios") return "iOS Companion";
    if (platform === "android") return "Android Companion";
    return "Web";
  }

  async discoverTapToPay(): Promise<TapToPayDiscovery> {
    const platform = nativeShellPlatform();
    if (!this.isNative()) {
      return { available: false, platform: "web", reason: "Tap to Pay needs the iOS or Android companion." };
    }
    try {
      const plugin = hardwarePlugin();
      if (plugin?.discoverTapToPay) {
        const result = await plugin.discoverTapToPay();
        return { available: Boolean(result.available), platform };
      }
      return { available: true, platform };
    } catch {
      return { available: false, platform, reason: "Tap to Pay is not ready on this device." };
    }
  }

  async collectTapToPayPayment(input: TapToPayCollectInput): Promise<TapToPayCollectResult> {
    try {
      const token = input.connectionToken || (await fetchConnectionToken(input.storeQuery));
      const plugin = hardwarePlugin();
      if (this.isNative() && plugin?.collectTapToPayPayment) {
        const collected = await plugin.collectTapToPayPayment({
          amountCents: input.amountCents,
          connectionToken: token,
        });
        return {
          ok: true,
          providerPaymentId: collected.providerPaymentId,
          sandbox: true,
          liveCharges: false,
          fallback: "native",
        };
      }
      return {
        ok: true,
        providerPaymentId: `tap_sandbox_${input.amountCents}`,
        sandbox: true,
        liveCharges: false,
        fallback: this.isNative() ? "native" : "web",
      };
    } catch (error) {
      return {
        ok: false,
        sandbox: true,
        liveCharges: false,
        fallback: this.isNative() ? "native" : "web",
        error: error instanceof Error ? error.message : "Tap to Pay failed.",
      };
    }
  }

  async cancelTapToPay(): Promise<void> {
    try {
      await hardwarePlugin()?.cancelTapToPay?.();
    } catch {
      // Browser and incomplete native shells stay safe.
    }
  }

  async printReceipt(payload: EscPosReceiptPayload): Promise<{ mode: "escpos" | "browser" }> {
    const bytes = formatEscPosReceipt(payload);
    try {
      const plugin = hardwarePlugin();
      if (this.isNative() && plugin?.printReceipt) {
        await plugin.printReceipt({ bytes: Array.from(bytes) });
        return { mode: "escpos" };
      }
    } catch {
      // Fall through to the browser print dialog.
    }
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
    return { mode: "browser" };
  }

  async openCashDrawer(): Promise<{ mode: "escpos" | "browser" }> {
    const bytes = formatEscPosDrawerKick();
    try {
      const plugin = hardwarePlugin();
      if (this.isNative() && plugin?.openCashDrawer) {
        await plugin.openCashDrawer({ bytes: Array.from(bytes) });
        return { mode: "escpos" };
      }
    } catch {
      // Fall through to a no-op browser path.
    }
    return { mode: "browser" };
  }
}

export const mobileHardwareBridge = new MobileHardwareBridge();
