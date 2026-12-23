import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE public.saved_results (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
      result jsonb NOT NULL,
      terms_accepted_at timestamptz NOT NULL,
      reminder_due_at timestamptz NOT NULL,
      reminder_claimed_at timestamptz,
      reminder_sent_at timestamptz,
      reminder_cancelled_at timestamptz,
      cancellation_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      result_sent_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX saved_results_due_reminder_idx ON public.saved_results (reminder_due_at)
      WHERE reminder_claimed_at IS NULL AND reminder_cancelled_at IS NULL AND result_sent_at IS NOT NULL;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE public.saved_results;`.execute(db);
}
