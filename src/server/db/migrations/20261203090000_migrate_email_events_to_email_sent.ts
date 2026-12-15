import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * The four events that each traced one automatic email become `email_sent` events, the generic event now written for every
 * template email, so that the whole email history of a demand reads under a single type.
 * What the former events did not record stays unknown: the notified accounts (empty `recipients`) and whether a notification
 * was the daily email or the weekly digest (stored as the daily one). The migrated events carry no `message_id`,
 * which is how `down` tells them from the events written since.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    UPDATE public.events
    SET type = 'email_sent',
      data = jsonb_build_object(
        'email_type', 'demands.gestionnaire.nouvelles-demandes-a-traiter-daily',
        'email_label', 'Nouvelles demandes à traiter',
        'recipients', '[]'::jsonb
      )
    WHERE type = 'demand_notification_sent';

    UPDATE public.events
    SET type = 'email_sent',
      data = jsonb_build_object(
        'email_type', 'demands.ccrt.nouvelle-demande-chaleur-renouvelable',
        'email_label', 'Nouvelle demande d''accompagnement CCRT',
        'recipients', '[]'::jsonb
      )
    WHERE type = 'ccrt_demand_notification_sent';

    UPDATE public.events
    SET type = 'email_sent',
      data = jsonb_build_object(
        'email_type', 'demands.demandeur.enquete-satisfaction',
        'email_label', CASE WHEN (data->>'isSecondRelance')::boolean THEN 'Enquête de satisfaction (seconde relance)' ELSE 'Enquête de satisfaction' END,
        'recipients', '[{"type": "requester"}]'::jsonb
      )
    WHERE type = 'demand_relance_sent';

    UPDATE public.events
    SET type = 'email_sent',
      data = jsonb_build_object(
        'email_type', 'demands.demandeur.raccordement-non-realisable',
        'email_label', 'Raccordement non réalisable',
        'recipients', '[{"type": "requester"}]'::jsonb
      )
    WHERE type = 'demand_unrealizable_email_sent';
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`
    UPDATE public.events
    SET type = 'demand_notification_sent', data = '{}'::jsonb
    WHERE type = 'email_sent'
      AND data->>'email_type' = 'demands.gestionnaire.nouvelles-demandes-a-traiter-daily'
      AND data->'recipients' = '[]'::jsonb;

    UPDATE public.events
    SET type = 'ccrt_demand_notification_sent', data = '{}'::jsonb
    WHERE type = 'email_sent'
      AND data->>'email_type' = 'demands.ccrt.nouvelle-demande-chaleur-renouvelable'
      AND data->'recipients' = '[]'::jsonb;

    UPDATE public.events
    SET type = 'demand_relance_sent',
      data = jsonb_build_object('isSecondRelance', data->>'email_label' = 'Enquête de satisfaction (seconde relance)')
    WHERE type = 'email_sent'
      AND data->>'email_type' = 'demands.demandeur.enquete-satisfaction'
      AND NOT jsonb_path_exists(data, '$.recipients[*].message_id');

    UPDATE public.events
    SET type = 'demand_unrealizable_email_sent', data = '{}'::jsonb
    WHERE type = 'email_sent'
      AND data->>'email_type' = 'demands.demandeur.raccordement-non-realisable'
      AND NOT jsonb_path_exists(data, '$.recipients[*].message_id');
  `.execute(db);
}
