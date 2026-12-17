import { type Kysely, sql } from 'kysely';

/** Durable webhook receipts prevent retries from restoring an explicitly removed exclusion. */
export async function up(database: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE public.email_delivery_events (
      id uuid PRIMARY KEY,
      received_at timestamptz NOT NULL DEFAULT now()
    );
  `.execute(database);
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE public.email_delivery_events;`.execute(database);
}
