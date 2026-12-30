import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE TABLE network_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      network_type text NOT NULL CHECK (network_type IN ('reseau_de_chaleur', 'reseau_en_construction')),
      network_id integer NOT NULL,
      author_id uuid REFERENCES users(id) ON DELETE SET NULL,
      body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 250),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX network_notes_history ON network_notes(network_type, network_id, created_at DESC);
  `.execute(db);
}

export async function down(db: Kysely<unknown>) {
  await sql`DROP TABLE network_notes`.execute(db);
}
