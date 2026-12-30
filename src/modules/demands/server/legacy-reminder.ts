import { type RawBuilder, sql } from 'kysely';

// A user can keep Tuesday reminders while opting into per-recipient delivery.
// A colleague's legacy marker must not start their seven-day countdown early.
export function reminderReceivedDate(context: 'demand' | 'ccrt_demand', marked: RawBuilder<Date | null>) {
  const prefs = sql`u.preferences->'notifications'`;
  return sql<Date | null>`case
    when ${prefs}->>'new_demands' = 'weekly' and not (${prefs} ? 'status_changes')
      then ${marked} + ((8 - extract(dow from ${marked})::int) % 7)
    when ${prefs}->>'new_demands' in ('immediate','weekly','monthly') then
      case when not exists (select from demand_notifications n where n.user_id=u.id and n.kind='new_demands'
          and ${context === 'demand' ? sql`n.demand_id` : sql`n.ccrt_demand_id`}=d.id) then
      coalesce((select (min(e.created_at) at time zone 'Europe/Paris')::date from events e
        where e.context_type=${context} and e.context_id=d.id::text and e.type='email_sent'
          and e.data->>'email_type'='demands.notifications'
          and e.data->'recipients' @> jsonb_build_array(jsonb_build_object('id',u.id))),
        ${marked}) end
    else ${marked} end`;
}
