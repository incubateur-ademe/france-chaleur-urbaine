import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    ALTER TABLE user_permissions
      ADD COLUMN rcu_access text CHECK (rcu_access IN ('none','read','write')),
      ADD COLUMN renewable_access text CHECK (renewable_access IN ('none','read','write'));
    CREATE TABLE access_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('registration','extension','referral')),
      contact jsonb,
      scopes jsonb NOT NULL CHECK (jsonb_array_length(scopes) > 0),
      comment text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      notified_at timestamptz
    );
    CREATE INDEX access_requests_pending ON access_requests(created_at) WHERE notified_at IS NULL;
    CREATE INDEX access_requests_requester ON access_requests(requester_id);
    CREATE TABLE demand_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      demand_id uuid NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
      author_id uuid REFERENCES users(id) ON DELETE SET NULL,
      body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 250),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX demand_notes_history ON demand_notes(demand_id,created_at);
  `.execute(db);
}
export async function down(db: Kysely<unknown>) {
  await sql`
    DROP TABLE demand_notes, access_requests;
    ALTER TABLE user_permissions DROP COLUMN rcu_access, DROP COLUMN renewable_access;
  `.execute(db);
}
