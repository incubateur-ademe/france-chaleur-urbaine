import { useAtomValue } from 'jotai';

import { registrationConfirmationAtom } from '@/components/connexion/registration-confirmation';
import SimplePage from '@/components/shared/page/SimplePage';
import Button from '@/components/ui/Button';

export default function BravoPage() {
  const confirmation = useAtomValue(registrationConfirmationAtom);
  return (
    <SimplePage
      title="Inscription"
      description="Inscription presque terminée"
      className="bg-(--background-alt-grey) px-4 py-9 min-h-[75vh]"
    >
      <div className="mx-auto max-w-150 border border-(--border-default-grey) bg-(--background-default-grey) p-4 sm:p-6">
        <span aria-hidden="true" className="fr-icon-checkbox-circle-line text-(--text-default-success) before:size-12" />
        <h1 className="fr-h4 mt-4 mb-4">Votre demande a bien été envoyée</h1>
        <p className="text-lg mb-4">
          Un email de confirmation a été envoyé à <strong className="wrap-anywhere">{confirmation?.email ?? 'l’adresse renseignée'}</strong>
          . Cliquez sur le lien qu’il contient pour activer votre compte et y accéder.
        </p>
        {confirmation?.hasScope && (
          <div className="bg-(--background-contrast-info) text-(--text-default-info) p-4">
            <p className="flex items-start gap-2 font-medium mb-2">
              <span className="fr-icon-information-fill shrink-0" aria-hidden="true" />
              Votre périmètre sera vérifié par France Chaleur Urbaine.
            </p>
            <p className="mb-0">
              Vous recevrez un email dès qu’il sera validé. En attendant, votre compte reste utilisable sans accès aux données de ce
              périmètre.
            </p>
          </div>
        )}
        <div className="mt-8 flex justify-end">
          <Button size="large" href="/">
            Retour à l’accueil
          </Button>
        </div>
      </div>
    </SimplePage>
  );
}
