import { Layout, Link, Section, Text, Title } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';
import type { DeliveryFrequency, NotificationPreferences } from '@/modules/users/constants';

export type NotificationItem = {
  address: string;
  renewable: boolean;
  kind: keyof NotificationPreferences;
  status: string | null;
  id: string;
};
const titles = {
  immediate: 'Actualité de vos demandes',
  monthly: 'Résumé mensuel de vos demandes',
  weekly: 'Résumé hebdomadaire de vos demandes',
};
function DemandNotifications({ frequency, items }: { frequency: DeliveryFrequency; items: NotificationItem[] }) {
  return (
    <Layout>
      <Title>{titles[frequency]}</Title>
      <Text>Bonjour,</Text>
      {[false, true].map((renewable) => {
        const rows = items.filter((item) => item.renewable === renewable);
        if (!rows.length) {
          return null;
        }
        return (
          <Section key={String(renewable)}>
            <Text>
              <strong>{renewable ? 'Accompagnement en chaleur renouvelable' : 'Raccordement à un réseau de chaleur'}</strong>
            </Text>
            {[...Map.groupBy(rows, (item) => item.id)].map(([id, entries]) => (
              <Text key={id}>
                {entries[0].address} —{' '}
                {entries
                  .map((item) =>
                    item.kind === 'new_demands'
                      ? 'Nouvelle demande'
                      : item.kind === 'pending_demands_reminder'
                        ? 'Demande en attente de traitement'
                        : `Nouveau statut : ${item.status}`
                  )
                  .join(' · ')}
              </Text>
            ))}
            <Text>
              <Link href={renewable ? '/pro/demandes-chaleur-renouvelable' : '/pro/demandes'} campaign="demands.notifications">
                Consulter les demandes {renewable ? 'd’accompagnement' : 'de raccordement'}
              </Link>
            </Text>
          </Section>
        );
      })}
      <Text>
        <Link href="/pro/mon-compte?onglet=notifications" campaign="demands.notifications">
          Modifier mes notifications
        </Link>
      </Text>
    </Layout>
  );
}
export const scenarios = defineEmailScenarios<typeof DemandNotifications>({
  defaut: {
    label: 'Résumé des deux activités',
    props: {
      frequency: 'weekly',
      items: [
        { address: '14 rue des Lilas, Lyon', id: '1', kind: 'new_demands', renewable: false, status: null },
        { address: '8 rue du Port, Nantes', id: '2', kind: 'pending_demands_reminder', renewable: true, status: null },
        {
          address: '10 place du Marché, Nantes',
          id: '3',
          kind: 'status_changes',
          renewable: true,
          status: 'Recontacté pour premier échange',
        },
      ],
    },
  },
});
export default DemandNotifications;
