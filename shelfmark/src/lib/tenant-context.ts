// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { AsyncLocalStorage } from "node:async_hooks";

export type TenantContext = {
  userSub: string;
  storeId: string | null;
  role?: string | null;
};

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(context: TenantContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(
    {
      userSub: context.userSub,
      storeId: context.storeId,
      role: context.role ?? null,
    },
    fn,
  );
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

export function setTenantContext(context: TenantContext): void {
  const current = storage.getStore();
  if (!current) return;
  current.userSub = context.userSub;
  current.storeId = context.storeId;
  current.role = context.role ?? current.role ?? null;
}

export function clearTenantContext(): void {
  const current = storage.getStore();
  if (!current) return;
  current.userSub = "";
  current.storeId = null;
  current.role = null;
}
