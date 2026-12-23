import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import SimplePage from '@/components/shared/page/SimplePage';
import Button from '@/components/ui/Button';
import { zCancelResultReminder } from '@/modules/saved-results/constants';
import trpc from '@/modules/trpc/client';

/** A valid cancellation link requires no account and no second confirmation click. */
export default function CancelSavedResultReminderPage() {
  const router = useRouter();
  const cancellation = trpc.savedResults.cancelReminder.useMutation();
  const started = useRef(false);
  const [cancelled, setCancelled] = useState(false);
  const parsed = zCancelResultReminder.safeParse({ token: router.query.token });
  const token = parsed.success ? parsed.data.token : null;
  const { mutate } = cancellation;
  useEffect(() => {
    if (!router.isReady || !token || started.current) {
      return;
    }
    started.current = true;
    mutate({ token }, { onSuccess: () => setCancelled(true) });
  }, [router.isReady, token, mutate]);
  return (
    <SimplePage title="Annuler le rappel de résultat" layout="center">
      <h1>Annuler le rappel de résultat</h1>
      {cancelled ? (
        <p role="status">Votre rappel a été annulé. Aucun rappel de résultat ne vous sera envoyé.</p>
      ) : router.isReady && !token ? (
        <p>Ce lien d’annulation est invalide.</p>
      ) : cancellation.isError ? (
        <>
          <p>L’annulation n’a pas abouti. Veuillez réessayer.</p>
          <Button onClick={() => token && cancellation.mutate({ token }, { onSuccess: () => setCancelled(true) })}>Réessayer</Button>
        </>
      ) : (
        <p role="status">Annulation de votre rappel en cours…</p>
      )}
    </SimplePage>
  );
}
