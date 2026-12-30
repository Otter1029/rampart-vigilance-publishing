// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { sql, sqlOne } from "./db";

export async function ensureSetupProgress(storeId: string): Promise<void> {
  const store = await sqlOne<{ is_flagship: boolean }>(`select is_flagship from stores where id = $1`, [storeId]);
  if (store?.is_flagship) {
    await sql(
      `insert into store_setup_progress (store_id, current_step, completed_steps, finished_at)
       values ($1, 7, ARRAY[1,2,3,4,5,6,7], now())
       on conflict (store_id) do nothing`,
      [storeId],
    );
    return;
  }
  await sql(
    `insert into store_setup_progress (store_id, current_step, completed_steps)
     values ($1, 2, ARRAY[1])
     on conflict (store_id) do nothing`,
    [storeId],
  );
}

export async function loadSetupProgress(storeId: string) {
  await ensureSetupProgress(storeId);
  return sqlOne<{
    current_step: number;
    completed_steps: number[];
    saved_for_later: boolean;
    finished_at: string | null;
  }>(
    `select current_step, completed_steps, saved_for_later, finished_at::text
       from store_setup_progress where store_id = $1`,
    [storeId],
  );
}
