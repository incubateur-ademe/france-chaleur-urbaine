import { businessRules } from '@/modules/app/business-rules';
import { sendEmailTemplate } from '@/modules/email';
import { recordEmailsSent, type SentEmail } from '@/modules/email/server/audit';
import type { NotificationItem } from '@/modules/email/templates/demands/notifications';
import type { DeliveryFrequency } from '@/modules/users/constants';
import { kdb, sql } from '@/server/db/kysely';
import { processInParallel } from '@/utils/async';

type Delivery = {
  id: string;
  user_id: string;
  email: string;
  frequency: DeliveryFrequency;
  kind: NotificationItem['kind'];
  demand_id: string | null;
  ccrt_demand_id: string | null;
  address: string | null;
  status: string | null;
  allowed: boolean;
};

// Use local calendar boundaries, including across daylight-saving changes. Selecting all
// overdue rows also catches up a digest after a clock outage.
export async function deliverDemandNotifications(now = new Date()) {
  const clock = sql`${now.toISOString()}::timestamptz`;
  const paris = sql`(${clock} at time zone 'Europe/Paris')`;
  const days = sql.lit(businessRules.unhandledDemandReminderDays.value);
  const due = sql`
   select n.id,n.user_id,u.preferences->'notifications'->>n.kind as frequency
   from demand_notifications n join users u on u.id=n.user_id
   where n.available_at<=${clock} and (
     coalesce(u.preferences->'notifications'->>n.kind,'none') not in ('immediate','weekly','monthly')
     or (n.available_at at time zone 'Europe/Paris') +
       case when n.kind='pending_demands_reminder' then make_interval(days=>${days}) else interval '0' end
       <= case u.preferences->'notifications'->>n.kind
         when 'weekly' then date_trunc('week',${paris}-interval '10 hours')+interval '10 hours'
         when 'monthly' then date_trunc('month',${paris}-interval '10 hours')+interval '10 hours'
         else ${paris} end
   )`;
  // One transaction per outgoing message so a later SMTP failure cannot roll back a previous send.
  const { rows } = await sql<{ user_id: string; frequency: string | null; single_id: string | null }>`
    select distinct user_id,frequency,case when frequency='immediate' then id end as single_id from (${due}) q
  `.execute(kdb);
  const failures: unknown[] = [];
  await processInParallel(rows, businessRules.emailSendConcurrency.value, async ({ user_id, frequency, single_id }) => {
    try {
      const sent = await kdb.transaction().execute(async (tx) => {
        // Competing clock ticks never split the same recipient's digest.
        const lock = await sql<{
          locked: boolean;
        }>`select pg_try_advisory_xact_lock(hashtextextended(${single_id ?? `${user_id}:${frequency}`},0)) as locked`.execute(tx);
        if (!lock.rows[0].locked) {
          return [];
        }
        const { rows: batch } = await sql<Delivery>`
   select n.*,u.email,q.frequency,coalesce(d.legacy_values->>'Adresse',c.address) as address,
     (q.frequency in ('immediate','weekly','monthly')
      and exists(select from demand_notification_recipients(n.demand_id,n.ccrt_demand_id) r where r.user_id=n.user_id)
      and (n.kind<>'new_demands' or (coalesce(d.legacy_values->>'Status','')<>'Non réalisable' and c.reopened_at is null))
      and not exists(select from email_blocked_contacts b where b.email=lower(trim(u.email)))) as allowed
   from (${due}) q join demand_notifications n on n.id=q.id join users u on u.id=n.user_id
   left join demands d on d.id=n.demand_id
   left join demands_chaleur_renouvelable c on c.id=n.ccrt_demand_id
   where q.user_id=${user_id} and q.frequency is not distinct from ${frequency}
   and (${single_id}::uuid is null or n.id=${single_id})
   order by n.available_at,n.id for update of n skip locked`.execute(tx);
        const discard = async (ids: string[]) => {
          if (ids.length) {
            await tx.deleteFrom('demand_notifications').where('id', 'in', ids).execute();
          }
        };
        await discard(batch.filter((row) => !row.allowed).map((row) => row.id));
        const group = batch.filter((row) => row.allowed);
        const audit: SentEmail[] = [];
        if (!group.length) {
          return audit;
        }
        const first = group[0];
        const items = new Map<string, NotificationItem>();
        for (const row of group) {
          const id = row.demand_id ?? row.ccrt_demand_id!;
          const renewable = !!row.ccrt_demand_id;
          items.set(`${renewable}:${id}:${row.kind}`, {
            address: row.address || `Demande ${id}`,
            id,
            kind: row.kind,
            renewable,
            status: row.status,
          });
        }
        const emailType = 'demands.notifications';
        const result = await sendEmailTemplate(
          emailType,
          { email: first.email, id: user_id },
          { frequency: first.frequency, items: [...items.values()] },
          { onExcluded: 'skip', trace: false }
        );
        if (result) {
          for (const item of new Map([...items.values()].map((item) => [`${item.renewable}:${item.id}`, item])).values()) {
            audit.push({
              emailType,
              recipient: { id: user_id, message_id: result.messageId, type: 'user' },
              trace: item.renewable ? { ccrtDemandId: item.id } : { demandId: item.id },
            });
          }
        }
        const repeats = new Set(
          group.filter((row) => result && row.kind === 'pending_demands_reminder' && frequency !== 'immediate').map((row) => row.id)
        );
        if (repeats.size) {
          // Move the seven-day threshold just beyond this period's cut-off.
          await tx
            .updateTable('demand_notifications')
            .set({ available_at: sql`((${paris} - make_interval(days=>${days}) + interval '1 second') at time zone 'Europe/Paris')` })
            .where('id', 'in', [...repeats])
            .execute();
        }
        await discard(group.map((row) => row.id).filter((id) => !repeats.has(id)));
        return audit;
      });
      if (sent.length) {
        await recordEmailsSent(sent);
      }
    } catch (error) {
      failures.push(error);
    }
  });
  if (failures.length) {
    throw new AggregateError(failures, 'Échec des notifications de demandes');
  }
}
