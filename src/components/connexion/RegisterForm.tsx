import { Stepper } from '@codegouvfr/react-dsfr/Stepper';
import { useSetAtom } from 'jotai';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import Link from '@/components/ui/Link';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { DEMAND_TRACKING_PAGE_PATH } from '@/modules/demand-tracking/constants';
import { canRequestAccess, zAccessRequest } from '@/modules/permissions/access';
import AccessSteps, { type AccessDraft } from '@/modules/permissions/client/AccessSteps';
import { postFetchJSON } from '@/utils/network';

import PersonalStep from './PersonalStep';
import ReviewStep from './ReviewStep';
import type { Consent, Identity, Personal, Step } from './registration';
import { registrationConfirmationAtom } from './registration-confirmation';
import StructureStep from './StructureStep';

const steps = ['Informations personnelles', 'Votre structure', 'Périmètre demandé', 'Permissions demandées', 'Vérification et envoi'];
/**
 * Keeps all drafts in memory until the user confirms the complete registration.
 */
export default function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const setConfirmation = useSetAtom(registrationConfirmationAtom);
  const [step, setStep] = useState<Step>(1);
  const [personal, setPersonal] = useState<Personal>({ email: '', first_name: '', last_name: '', password: '', phone: '' });
  const [structure, setStructure] = useState<Omit<Identity, keyof Personal>>({
    entreprise: null,
    role: 'professionnel',
    structure_name: '',
    structure_other: '',
  });
  const [draft, setDraft] = useState<AccessDraft>({ comment: '', scopes: [] });
  const [consent, setConsent] = useState<Consent>({ accept_cgu: false, optin_newsletter: false });
  const stepper = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);

  // Move keyboard and scroll position back to the heading after a step change.
  useEffect(() => {
    if (previousStep.current !== step) {
      stepper.current?.focus({ preventScroll: true });
      stepper.current?.scrollIntoView({ block: 'start' });
      previousStep.current = step;
    }
  }, [step]);
  const personalOnly = !canRequestAccess(structure.structure_type);
  const identity = {
    ...structure,
    email: personal.email,
    first_name: personal.first_name,
    last_name: personal.last_name,
    phone: personal.phone,
  };
  const handleAccess = (values: AccessDraft, next: Step) => {
    setDraft(values);
    setStep(next);
  };
  return (
    <div className="mx-auto max-w-150">
      <h1 className={step === 1 ? 'text-(--text-title-blue-france) mb-4' : 'sr-only'}>Créer votre compte professionnel</h1>
      {step === 1 && (
        <p className="text-lg mb-4">Accédez aux outils avancés de France Chaleur Urbaine et suivez les demandes sur votre périmètre.</p>
      )}
      <div className="border border-(--border-default-grey) bg-(--background-default-grey) p-4 sm:p-6">
        <div ref={stepper} tabIndex={-1} className="scroll-mt-6 outline-none">
          <Stepper className="mb-4" currentStep={step} stepCount={steps.length} title={steps[step - 1]} nextTitle={steps[step]} />
        </div>
        {step === 1 && (
          <PersonalStep
            defaultValues={personal}
            onSubmit={(values) => {
              setPersonal(values);
              setStep(2);
            }}
          />
        )}
        {step === 2 && (
          <StructureStep
            defaultValues={identity}
            onChangeStep={(values, back) => {
              setStructure({
                entreprise: values.entreprise,
                role: values.role,
                structure_name: values.structure_name,
                structure_other: values.structure_type === 'autre' ? values.structure_other : '',
                structure_type: values.structure_type,
              });
              setStep(back ? 1 : !canRequestAccess(values.structure_type) ? 5 : 3);
            }}
          />
        )}
        {(step === 3 || step === 4) && (
          <AccessSteps
            key={step}
            step={step}
            draft={draft}
            onBack={(values) => handleAccess(values, step === 3 ? 2 : 3)}
            onContinue={(values) => handleAccess(values, step === 3 && values.scopes.length ? 4 : 5)}
          />
        )}
        {step === 5 && (
          <ReviewStep
            identity={identity}
            draft={personalOnly ? undefined : draft}
            defaultValues={consent}
            onEdit={(values, next) => {
              setConsent(values);
              setStep(next);
            }}
            onSend={async (values) => {
              const accessRequest = !personalOnly && draft.scopes.length ? zAccessRequest.parse(draft) : undefined;
              await postFetchJSON('/api/auth/register', { ...identity, ...personal, ...values, accessRequest });
              setConfirmation({ email: personal.email, hasScope: !!accessRequest });
              trackPostHogEvent('account:created');
              router.push('/inscription/bravo');
            }}
          />
        )}
      </div>
      {step === 1 && (
        <div className="mt-5 flex flex-wrap justify-between gap-3 text-sm">
          <Link href={`/connexion?${searchParams?.toString() ?? ''}`}>Se connecter</Link>
          <Link href={DEMAND_TRACKING_PAGE_PATH}>Suivre ma demande sans compte</Link>
        </div>
      )}
    </div>
  );
}
