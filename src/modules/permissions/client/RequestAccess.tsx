import { useQueryState } from 'nuqs';
import { useState } from 'react';

import Button from '@/components/ui/Button';
import trpc from '@/modules/trpc/client';

import { AccessDialog } from './AccessDialog';
import AccessSteps from './AccessSteps';

export default function RequestAccess() {
  const [sent, setSent] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [request, setRequest] = useQueryState('demander');
  const submit = trpc.permissions.access.submit.useMutation();
  const close = () => {
    setDialog(false);
    void setRequest(null);
  };
  return (
    <div className="space-y-3">
      {sent && (
        <p role="status" className="fr-alert fr-alert--success">
          Votre demande a été envoyée à l’équipe France Chaleur Urbaine.
        </p>
      )}
      <Button iconId="fr-icon-add-line" onClick={() => setDialog(true)}>
        Demander l'accès à un réseau ou un territoire
      </Button>
      {(dialog || request === '1') && (
        <AccessDialog
          title="Demander un accès"
          description="Indiquez le territoire ou les réseaux de chaleur sur lesquels votre collectivité souhaite suivre les demandes et les données."
          onClose={close}
        >
          <AccessSteps
            onBack={close}
            onSend={async (input) => {
              await submit.mutateAsync(input);
              close();
              setSent(true);
            }}
          />
        </AccessDialog>
      )}
    </div>
  );
}
