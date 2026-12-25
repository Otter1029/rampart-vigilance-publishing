// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import type { PaymentProviderAdapter, PaymentProviderName } from "./adapter";
import { CloverRestPayAdapter } from "./clover-adapter";
import { ExternalTerminalAdapter } from "./external-terminal-adapter";
import { SquareAdapter } from "./square-adapter";
import { StripeConnectTerminalAdapter } from "./stripe-connect-adapter";

const adapters: Record<PaymentProviderName, PaymentProviderAdapter> = {
  SQUARE: new SquareAdapter(),
  STRIPE_CONNECT: new StripeConnectTerminalAdapter(),
  EXTERNAL_TERMINAL: new ExternalTerminalAdapter(),
  CLOVER_REST_PAY: new CloverRestPayAdapter(),
};

export function paymentAdapter(provider: PaymentProviderName): PaymentProviderAdapter {
  return adapters[provider];
}

export { platformFeeCents } from "./adapter";
export type { PaymentProviderAdapter, PaymentProviderName, TenderProvider } from "./adapter";
export { createSandboxConnectionToken, StripeConnectTerminalAdapter } from "./stripe-connect-adapter";
export { CloverRestPayAdapter, signCloverPayload, verifyCloverSignature } from "./clover-adapter";
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
