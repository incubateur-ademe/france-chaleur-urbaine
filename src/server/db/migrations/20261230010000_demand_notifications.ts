import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    ALTER TABLE users ALTER COLUMN preferences SET DEFAULT
      '{"email_signature":null,"notifications":{"new_demands":"immediate","pending_demands_reminder":"weekly","status_changes":"none"}}'::jsonb;

    CREATE TABLE demand_notifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      demand_id uuid REFERENCES demands(id) ON DELETE CASCADE,
      ccrt_demand_id uuid REFERENCES demands_chaleur_renouvelable(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK(kind IN ('new_demands','pending_demands_reminder','status_changes')),
      status text,
      available_at timestamptz NOT NULL DEFAULT now(),
      CHECK (num_nonnulls(demand_id, ccrt_demand_id) = 1)
    );
    CREATE INDEX demand_notifications_due ON demand_notifications(available_at);
    CREATE INDEX demand_notifications_user ON demand_notifications(user_id);
    CREATE INDEX demand_notifications_rcu ON demand_notifications(demand_id);
    CREATE INDEX demand_notifications_ccrt ON demand_notifications(ccrt_demand_id);

    -- Resolve the audience both at publication and again at delivery.
    CREATE FUNCTION demand_notification_recipients(rcu uuid, ccrt uuid) RETURNS TABLE(user_id uuid)
    LANGUAGE sql STABLE AS $$
      SELECT p.user_id FROM demands d
      JOIN user_permissions p ON p.type=d.network_type AND p.resource_id=d.network_id::text
      JOIN users u ON u.id=p.user_id
      WHERE d.id=rcu AND d.validated AND d.deleted_at IS NULL
        AND u.active AND u.role IN ('gestionnaire','collectivite','alec')
        AND coalesce(p.rcu_access,'write')='write'
        AND (p.territory_codes IS NULL OR d.commune_code=ANY(p.territory_codes) OR d.arrondissement_code=ANY(p.territory_codes))
      UNION
      SELECT p.user_id FROM demands_chaleur_renouvelable d
      JOIN user_permissions p ON (
        (p.type='custom_territory' AND p.resource_id=ANY(d.custom_territory_ids::text[]))
        OR p.resource_id=CASE p.type WHEN 'commune' THEN d.commune_code WHEN 'epci' THEN d.epci_code
          WHEN 'ept' THEN d.ept_code WHEN 'departement' THEN d.departement_code WHEN 'region' THEN d.region_code END
      )
      JOIN users u ON u.id=p.user_id
      WHERE d.id=ccrt AND d.validated AND d.archived_at IS NULL
        AND u.active AND u.role IN ('gestionnaire','collectivite','alec','ccrt')
        AND (p.renewable_access='write' OR (p.renewable_access IS NULL AND u.role='ccrt'))
    $$;

    CREATE FUNCTION queue_demand_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      rcu uuid;
      ccrt uuid;
      published boolean;
      visible boolean;
      changed boolean;
      current_status text;
      actor uuid := nullif(current_setting('fcu.notification_actor',true),'')::uuid;
    BEGIN
      IF TG_TABLE_NAME='demands' THEN
        rcu := NEW.id;
        visible := NEW.validated AND NEW.deleted_at IS NULL AND NEW.network_id IS NOT NULL;
        published := TG_OP='INSERT' OR NOT OLD.validated OR
          (OLD.network_type,OLD.network_id) IS DISTINCT FROM (NEW.network_type,NEW.network_id);
        current_status := coalesce(nullif(NEW.legacy_values->>'Status',''),'À traiter');
        changed := current_status IS DISTINCT FROM coalesce(nullif(OLD.legacy_values->>'Status',''),'À traiter');
      ELSE
        ccrt := NEW.id;
        visible := NEW.validated AND NEW.archived_at IS NULL;
        published := (TG_OP='INSERT' OR NOT OLD.validated) AND NEW.reopened_at IS NULL;
        current_status := NEW.status;
        changed := NEW.status IS DISTINCT FROM OLD.status;
      END IF;
      IF NOT visible OR published THEN
        DELETE FROM demand_notifications WHERE demand_id=rcu OR ccrt_demand_id=ccrt;
      END IF;
      IF NOT visible OR NOT (published OR changed) THEN RETURN NEW; END IF;
      IF changed AND current_status NOT IN ('À traiter','A traiter') THEN
        DELETE FROM demand_notifications WHERE (demand_id=rcu OR ccrt_demand_id=ccrt) AND kind='pending_demands_reminder';
      END IF;
      INSERT INTO demand_notifications(user_id,demand_id,ccrt_demand_id,kind,status,available_at)
      SELECT u.id,rcu,ccrt,k.kind,CASE WHEN k.kind='status_changes' THEN current_status END,now()
      FROM demand_notification_recipients(rcu,ccrt) r JOIN users u ON u.id=r.user_id
      CROSS JOIN (VALUES ('new_demands'),('pending_demands_reminder'),('status_changes')) k(kind)
      WHERE u.preferences->'notifications'->>k.kind IN ('immediate','weekly','monthly')
        AND CASE k.kind
          WHEN 'new_demands' THEN published AND current_status<>'Non réalisable'
            AND (u.preferences->'notifications'->>k.kind<>'weekly' OR u.preferences->'notifications' ? 'status_changes')
          WHEN 'pending_demands_reminder' THEN current_status IN ('À traiter','A traiter')
          WHEN 'status_changes' THEN NOT published AND changed AND u.id IS DISTINCT FROM actor
        END;
      RETURN NEW;
    END $$;
    CREATE TRIGGER notify_rcu AFTER INSERT OR UPDATE OF validated,network_id,network_type,deleted_at,legacy_values
      ON demands FOR EACH ROW EXECUTE FUNCTION queue_demand_notifications();
    CREATE TRIGGER notify_ccrt AFTER INSERT OR UPDATE OF validated,status,archived_at
      ON demands_chaleur_renouvelable FOR EACH ROW EXECUTE FUNCTION queue_demand_notifications();
  `.execute(db);
}

export async function down(db: Kysely<unknown>) {
  await sql`
    DROP TRIGGER notify_rcu ON demands;
    DROP TRIGGER notify_ccrt ON demands_chaleur_renouvelable;
    DROP FUNCTION queue_demand_notifications();
    DROP FUNCTION demand_notification_recipients(uuid,uuid);
    DROP TABLE demand_notifications;
    ALTER TABLE users ALTER COLUMN preferences SET DEFAULT
      '{"email_signature":null,"notifications":{"new_demands":"daily","pending_demands_reminder":true}}'::jsonb;
  `.execute(db);
}
