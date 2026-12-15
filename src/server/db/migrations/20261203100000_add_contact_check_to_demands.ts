import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Contact check sent to the requester 60 days after the demand got its « Recontacté » status, on both demand tables.
 * The answer, the comment and the link token of the former satisfaction survey leave `demands.legacy_values` for typed columns,
 * so that the links of the emails already sent keep working.
 * `handled_at` is backfilled from the first status event of each demand, for the demands taken in charge since 1 September 2026:
 * those already past the delay get the check at the first run, the ones handled earlier never do.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.demands
      ADD COLUMN handled_at timestamptz,
      ADD COLUMN requester_contacted boolean,
      ADD COLUMN requester_contact_comment text,
      ADD COLUMN requester_token uuid,
      ADD COLUMN sent_emails jsonb NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE public.demands_chaleur_renouvelable
      ADD COLUMN handled_at timestamptz,
      ADD COLUMN requester_contacted boolean,
      ADD COLUMN requester_contact_comment text,
      ADD COLUMN requester_token uuid,
      ADD COLUMN sent_emails jsonb NOT NULL DEFAULT '{}'::jsonb;

    UPDATE public.demands
    SET
      requester_contacted = CASE legacy_values->>'Recontacté par le gestionnaire' WHEN 'Oui' THEN true WHEN 'Non' THEN false END,
      requester_contact_comment = nullif(legacy_values->>'Commentaire relance', ''),
      requester_token = nullif(legacy_values->>'Relance ID', '')::uuid,
      legacy_values = legacy_values - 'Recontacté par le gestionnaire' - 'Commentaire relance' - 'Relance ID'
    WHERE legacy_values ?| array['Recontacté par le gestionnaire', 'Commentaire relance', 'Relance ID'];

    UPDATE public.demands d
    SET handled_at = first_contact.handled_at
    FROM (
      SELECT context_id, min(created_at) AS handled_at
      FROM public.events
      WHERE context_type = 'demand'
        AND type IN ('demand_updated', 'api_demand_updated')
        AND coalesce(data->>'Status', data->>'statut') = 'Recontacté pour étude'
      GROUP BY context_id
      HAVING min(created_at) >= timestamptz '2026-09-01 00:00 Europe/Paris'
    ) first_contact
    WHERE d.id::text = first_contact.context_id;

    UPDATE public.demands_chaleur_renouvelable d
    SET handled_at = first_contact.handled_at
    FROM (
      SELECT context_id, min(created_at) AS handled_at
      FROM public.events
      WHERE context_type = 'ccrt_demand'
        AND type = 'ccrt_demand_updated'
        AND data->'changes'->'status'->>'to' = 'Recontacté pour premier échange'
      GROUP BY context_id
      HAVING min(created_at) >= timestamptz '2026-09-01 00:00 Europe/Paris'
    ) first_contact
    WHERE d.id::text = first_contact.context_id;

    CREATE UNIQUE INDEX demands_requester_token_idx ON public.demands (requester_token);
    CREATE UNIQUE INDEX demands_chaleur_renouvelable_requester_token_idx ON public.demands_chaleur_renouvelable (requester_token);

    DROP INDEX IF EXISTS public.idx_demands_relance_a_activer;
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    CREATE INDEX IF NOT EXISTS idx_demands_relance_a_activer
      ON public.demands USING btree (((legacy_values ->> 'Relance à activer'::text)))
      WHERE ((legacy_values ->> 'Relance à activer'::text) = 'true'::text);

    UPDATE public.demands
    SET legacy_values = legacy_values || jsonb_strip_nulls(jsonb_build_object(
      'Recontacté par le gestionnaire', CASE requester_contacted WHEN true THEN 'Oui' WHEN false THEN 'Non' END,
      'Commentaire relance', requester_contact_comment,
      'Relance ID', requester_token::text
    ))
    WHERE requester_contacted IS NOT NULL OR requester_contact_comment IS NOT NULL OR requester_token IS NOT NULL;

    ALTER TABLE public.demands_chaleur_renouvelable
      DROP COLUMN handled_at,
      DROP COLUMN requester_contacted,
      DROP COLUMN requester_contact_comment,
      DROP COLUMN requester_token,
      DROP COLUMN sent_emails;

    ALTER TABLE public.demands
      DROP COLUMN handled_at,
      DROP COLUMN requester_contacted,
      DROP COLUMN requester_contact_comment,
      DROP COLUMN requester_token,
      DROP COLUMN sent_emails;
  `.execute(db);
}
