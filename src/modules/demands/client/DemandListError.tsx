import Button from '@/components/ui/Button';

export default function DemandListError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="fr-alert fr-alert--error fr-container my-6">
      <p>Impossible de charger les demandes.</p>
      <Button priority="secondary" className="mt-3" onClick={retry}>
        Réessayer
      </Button>
    </div>
  );
}
