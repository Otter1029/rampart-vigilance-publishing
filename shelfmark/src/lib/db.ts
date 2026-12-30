// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { AsyncLocalStorage } from "node:async_hooks";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { currentTenant } from "./tenant-context";

let appRoleExists: boolean | undefined;

async function cypressboundAppRoleExists(
  query: (text: string, params?: unknown[]) => Promise<unknown>,
): Promise<boolean> {
  if (appRoleExists !== undefined) return appRoleExists;
  try {
    const rows = (await query(`select 1 as ok from pg_roles where rolname = 'cypressbound_app'`)) as unknown;
    const list = Array.isArray(rows)
      ? rows
      : rows && typeof rows === "object" && "rows" in rows
        ? ((rows as { rows: unknown[] }).rows ?? [])
        : [];
    appRoleExists = list.length > 0;
  } catch {
    appRoleExists = false;
  }
  return appRoleExists;
}

function productionDatabase(): boolean {
  return process.env.NODE_ENV === "production";
}

function restrictedQueryRequired(): boolean {
  const tenant = currentTenant();
  return productionDatabase() || Boolean(tenant?.userSub || tenant?.storeId);
}

async function applyTenantContext(query: (text: string, params?: unknown[]) => Promise<unknown>): Promise<void> {
  const tenant = currentTenant();
  const production = productionDatabase();
  if (!production && !tenant?.userSub && !tenant?.storeId) return;
  await query(`select set_config('app.current_user_sub', $1, true)`, [tenant?.userSub ?? ""]);
  await query(`select set_config('app.current_store_id', $1, true)`, [tenant?.storeId ?? ""]);
  await query(`select set_config('app.current_role', $1, true)`, [tenant?.role ?? ""]);
  const configuredRole = process.env.APP_DB_ROLE?.trim() || "cypressbound_app";
  if (production && configuredRole !== "cypressbound_app") {
    throw new Error("Restricted database role is not configured.");
  }
  if (await cypressboundAppRoleExists(query)) {
    await query("set local role cypressbound_app");
    return;
  }
  if (production) {
    appRoleExists = undefined;
    throw new Error("Restricted database role is not configured.");
  }
}

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

export type SqlQuery = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const activeQuery = new AsyncLocalStorage<SqlQuery>();

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const nested = activeQuery.getStore();
  if (nested) return nested<T>(text, params);
  if (restrictedQueryRequired()) {
    return withTransaction(async (query) => query<T>(text, params));
  }
  return privilegedQuery<T>(text, params);
}

async function privilegedQuery<T>(text: string, params: unknown[]): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.dbPool.query(text, params)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

export async function sqlPrivileged<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return privilegedQuery<T>(text, params);
}

export async function sqlOnePrivileged<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await sqlPrivileged<T>(text, params);
  return rows[0] ?? null;
}

export async function sqlOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

export async function queryOne<T = Record<string, unknown>>(
  query: SqlQuery,
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function withTransaction<T>(fn: (query: SqlQuery) => Promise<T>): Promise<T> {
  const nested = activeQuery.getStore();
  if (nested) return fn(nested);
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    const client = await cache.dbPool.connect();
    const query: SqlQuery = async (text, params = []) => (await client.query(text, params)).rows;
    try {
      await client.query("begin");
      await applyTenantContext((text, params = []) => client.query(text, params));
      const result = await activeQuery.run(query, () => fn(query));
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  const db = await cache.dbLocal;
  return db.transaction(async (tx) => {
    const query: SqlQuery = async (text, params = []) => (await tx.query(text, params)).rows as never;
    await applyTenantContext((text, params = []) => tx.query(text, params));
    return activeQuery.run(query, () => fn(query));
  });
}

async function startLocal(): Promise<PGlite> {
  const override = process.env.CYPRESSBOUND_PGLITE_DIR?.trim() ?? "";
  const dataDir = override === "memory" || (override === "" && process.env.NODE_ENV === "production")
    ? undefined
    : (override || ".pglite");
  const db = new PGlite(dataDir);
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    await db.exec(`do $$ begin execute format('grant cypressbound_app to %I', current_user); exception when others then null; end $$`);
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
