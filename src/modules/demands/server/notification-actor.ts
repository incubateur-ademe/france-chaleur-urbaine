import type { Transaction } from 'kysely';

import { type DB, sql } from '@/server/db/kysely';

// Transaction-local so the trigger can exclude the author without leaking identity across pooled connections.
export async function setNotificationActor(tx: Transaction<DB>, userId: string) {
  await sql`select set_config('fcu.notification_actor',${userId},true)`.execute(tx);
}
