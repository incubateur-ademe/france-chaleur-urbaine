import { getContactCheckUrl } from '@/modules/demand-contact-check/constants';
import { Button, Layout, Section, Text } from '@/modules/email/react-email/components';
import { defineEmailScenarios } from '@/modules/email/scenarios';

const campaign = 'demands.demandeur.verification-contact-chaleur-renouvelable';

type VerificationContactChaleurRenouvelableProps = {
  firstName: string;
  /** Deposit date of the demand, already formatted. */
  date: string;
  address: string;
  /** Structure of the CCRT account that took the demand in charge, null when unknown. */
  advisorName: string | null;
  token: string;
};

/**
 * Asks the requester of an accompaniment demand, 60 days after a CCRT took it in charge, whether the advisor did contact them.
 */
const VerificationContactChaleurRenouvelable = ({
  firstName,
  date,
  address,
  advisorName,
  token,
}: VerificationContactChaleurRenouvelableProps) => {
  const advisor = advisorName ?? 'votre conseiller chaleur renouvelable';
  const toAdvisor = `à ${advisor}`;
  return (
    <Layout>
      <Text>Bonjour {firstName},</Text>
      <Text>
        Le {date}, vous avez utilisé France Chaleur Urbaine pour être accompagné(e) dans le choix d'un mode de chauffage renouvelable pour
        le <b>{address}</b>.{' '}
        {advisorName ? (
          <>
            Votre demande a été transmise à <b>{advisorName}</b>, conseiller chaleur renouvelable sur votre territoire.
          </>
        ) : (
          'Votre demande a été transmise à un conseiller chaleur renouvelable de votre territoire.'
        )}
      </Text>
      <Text>
        France Chaleur Urbaine met en relation, mais n'assure pas l'accompagnement lui-même&nbsp;:{' '}
        <b>c'est {toAdvisor} de vous contacter</b> et d'étudier votre projet avec vous. Ce conseiller nous a indiqué avoir pris votre
        demande en charge, et nous souhaitons nous assurer que le contact a bien eu lieu de votre côté.
      </Text>
      <Text>
        <b>Avant de répondre, pensez à vérifier vos courriers indésirables (spams)</b>&nbsp;: les messages des conseillers y arrivent
        parfois.
      </Text>
      <Text>Avez-vous été contacté(e) au moins une fois par {advisor}&nbsp;?</Text>
      <Section style={{ alignItems: 'center', display: 'flex', justifyContent: 'center', padding: '8px 0' }}>
        <Button href={getContactCheckUrl(token, true)} campaign={campaign} content="contact-oui" style={{ marginRight: '8px' }}>
          👍 Oui, j'ai été contacté(e)
        </Button>
        <Button href={getContactCheckUrl(token, false)} campaign={campaign} content="contact-non">
          👎 Non, pas encore
        </Button>
      </Section>
      <Text>
        Si vous répondez «&nbsp;non&nbsp;», nous relançons directement {advisor}. Votre réponse nous permet aussi d'évaluer la qualité du
        service rendu.
      </Text>
      <Text>Bien cordialement,</Text>
      <Text>L'équipe France Chaleur Urbaine</Text>
    </Layout>
  );
};

const sampleProps = {
  address: '15 rue Victor Renelle, 93240 Stains',
  date: '12/05/2026',
  firstName: 'Alain',
  token: '00000000-0000-4000-8000-000000000000',
};

export const scenarios = defineEmailScenarios<typeof VerificationContactChaleurRenouvelable>({
  defaut: {
    label: 'Structure du conseiller connue',
    props: { ...sampleProps, advisorName: "Territoire d'énergie 86" },
  },
  sansStructure: {
    label: 'Structure du conseiller inconnue',
    props: { ...sampleProps, advisorName: null },
  },
});

export default VerificationContactChaleurRenouvelable;
