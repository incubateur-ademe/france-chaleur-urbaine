import { useState } from 'react';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { notify } from '@/modules/notification';

import type { SavedResultInput } from '../constants';
import { getSavedResultPath } from '../links';
import { SaveResultForm } from './SaveResultForm';

type ShareResultButtonProps = {
  parameters: Record<string, string> | null;
  result: Extract<SavedResultInput, { kind: 'renewable' }> | null;
};

/** Sharing offers a copyable public simulation link and a separate email form. */
export function ShareResultButton({ result, parameters }: ShareResultButtonProps) {
  const path = result ? getSavedResultPath(result) : parameters && `/chaleur-renouvelable/resultat?${new URLSearchParams(parameters)}`;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Button
        priority="secondary"
        iconId="fr-icon-share-forward-line"
        iconPosition="right"
        disabled={!path}
        onClick={() => {
          trackPostHogEvent('fcr_results:share_button_clicked');
          setCopied(false);
          setOpen(true);
        }}
      >
        Partager
      </Button>
      <Dialog title="Partager le lien de votre simulation" open={open} onOpenChange={setOpen}>
        {path && (
          <div className="flex flex-col gap-5">
            <Button
              priority="secondary"
              iconId="fr-icon-links-fill"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${window.location.origin}${path}`);
                } catch {
                  notify('error', 'Erreur lors de la copie');
                  return;
                }
                setCopied(true);
                trackPostHogEvent('result:shared', { method: 'copy', result_type: 'renewable' });
              }}
            >
              {copied ? 'Lien copié' : 'Copier le lien de ma simulation'}
            </Button>
            {result ? (
              <>
                <p className="mb-0">Saisissez votre email pour recevoir le lien de la simulation&nbsp;:</p>
                <SaveResultForm key={path} result={result} />
              </>
            ) : (
              <p className="mb-0">Pour recevoir le résultat par email, renseignez une adresse précise et le type de bâtiment.</p>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
