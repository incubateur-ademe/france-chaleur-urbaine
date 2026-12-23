import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Date of the last status change of a demand, on both demand tables: what the reminder of the demands stuck in a status reads.
 * Backfilled from the status events. A connection demand without any of them keeps null when it was deposited before the
 * audit log started (1 December 2025, status set in Airtable at an unknown date), and dates from its deposit otherwise.
 * The status merge of June 2026 (`demand_updated_by_system`) renamed statuses without anyone acting on the demands: it is
 * read to know which status a demand held, never as a change.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.demands ADD COLUMN status_changed_at timestamptz;
    ALTER TABLE public.demands_chaleur_renouvelable ADD COLUMN status_changed_at timestamptz;

    WITH status_events AS (
      SELECT
        context_id,
        created_at,
        type,
        coalesce(data->>'Status', data->>'statut', data#>>'{changes,Status,to}') AS status,
        lag(coalesce(data->>'Status', data->>'statut', data#>>'{changes,Status,to}'))
          OVER (PARTITION BY context_id ORDER BY created_at) AS previous_status
      FROM public.events
      WHERE context_type = 'demand'
        AND type IN ('demand_updated', 'api_demand_updated', 'demand_updated_by_system')
        AND coalesce(data->>'Status', data->>'statut', data#>>'{changes,Status,to}') IS NOT NULL
    ),
    last_changes AS (
      SELECT context_id, max(created_at) AS changed_at
      FROM status_events
      WHERE type <> 'demand_updated_by_system'
        AND status IS DISTINCT FROM previous_status
      GROUP BY context_id
    ),
    demand_dates AS (
      SELECT id, coalesce(nullif(legacy_values->>'Date de la demande', '')::timestamptz, created_at) AS demand_date
      FROM public.demands
    )
    UPDATE public.demands d
    SET status_changed_at = coalesce(
      last_changes.changed_at,
      CASE WHEN demand_dates.demand_date >= timestamptz '2025-12-01 00:00 Europe/Paris' THEN demand_dates.demand_date END
    )
    FROM demand_dates
    LEFT JOIN last_changes ON last_changes.context_id = demand_dates.id::text
    WHERE demand_dates.id = d.id;

    UPDATE public.demands_chaleur_renouvelable d
    SET status_changed_at = coalesce(
      (
        SELECT max(e.created_at)
        FROM public.events e
        WHERE e.context_type = 'ccrt_demand'
          AND e.context_id = d.id::text
          AND e.type = 'ccrt_demand_updated'
          AND e.data->'changes' ? 'status'
      ),
      d.created_at
    );

    ALTER TABLE public.demands ALTER COLUMN status_changed_at SET DEFAULT now();
    ALTER TABLE public.demands_chaleur_renouvelable ALTER COLUMN status_changed_at SET DEFAULT now();
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE public.demands DROP COLUMN status_changed_at;
    ALTER TABLE public.demands_chaleur_renouvelable DROP COLUMN status_changed_at;
  `.execute(db);
}
