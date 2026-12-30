import { clientConfig } from '@/client-config';
import { Button, Layout, Link, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

const Perimetre = ({ decisions, token }: { decisions: { label: string; approved: boolean; rights: string }[]; token?: string }) => (
  <Layout>
    <Text>Bonjour,</Text>
    <Text>L’équipe France Chaleur Urbaine a examiné votre demande d’accès.</Text>
    {decisions.map((d) => (
      <Text key={d.label + d.rights}>
        <strong>
          {d.label} · {d.approved ? 'Accès accepté' : 'Accès refusé'}
        </strong>
        <br />
        {d.rights}
      </Text>
    ))}
    {token ? (
      <>
        <Button href={`${clientConfig.websiteUrl}/reset-password/${token}`} campaign="auth.utilisateur.perimetre">
          Activer mon compte et choisir mon mot de passe
        </Button>
        <Text>
          Si ce lien a expiré, <Link href="/reset-password">demandez un nouveau lien</Link>.
        </Text>
      </>
    ) : (
      <Button href={`${clientConfig.websiteUrl}/pro/tableau-de-bord`} campaign="auth.utilisateur.perimetre">
        Accéder à mon espace
      </Button>
    )}
    <Text>
      Bien cordialement,
      <br />
      L’équipe France Chaleur Urbaine
    </Text>
  </Layout>
);
export const scenarios = defineEmailScenarios<typeof Perimetre>({
  defaut: {
    label: 'Décision sur le périmètre',
    props: { decisions: [{ approved: true, label: 'Grenoble', rights: 'Raccordement · Consulter' }] },
  },
});
export default Perimetre;
