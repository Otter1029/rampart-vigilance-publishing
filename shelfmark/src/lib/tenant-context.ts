// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { AsyncLocalStorage } from "node:async_hooks";

export type TenantContext = {
  userSub: string;
  storeId: string | null;
};

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(context: TenantContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(context, fn);
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

export function setTenantContext(context: TenantContext): void {
  const current = storage.getStore();
  if (current) {
    current.userSub = context.userSub;
    current.storeId = context.storeId;
    return;
  }
  storage.enterWith({ userSub: context.userSub, storeId: context.storeId });
}

export function clearTenantContext(): void {
  storage.enterWith(undefined as unknown as TenantContext);
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
