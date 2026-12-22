import Tag from '@codegouvfr/react-dsfr/Tag';

import Dialog from '@/components/ui/Dialog';

import { getTerritoryRestrictionLabels } from '../constants';
import type { PermissionWithLabel } from '../types';
import PermissionAutocomplete from './PermissionAutocomplete';

type NetworkTerritoryDialogProps = {
  /** The network permission whose territories are edited, null while the dialog is closed. */
  permission: Partial<PermissionWithLabel> | null;
  onClose: () => void;
  /** Called on every added or removed territory; null once none is left, i.e. the whole network. */
  onChange: (territoryCodes: string[] | null) => void;
};

/**
 * Restricts a network permission to communes or municipal arrondissements. Like the permissions themselves, every
 * change is applied at once: there is nothing to submit.
 */
function NetworkTerritoryDialog({ permission, onClose, onChange }: NetworkTerritoryDialogProps) {
  const codes = permission?.territory_codes ?? [];
  const labels = (permission && getTerritoryRestrictionLabels(permission)) ?? [];

  return (
    <Dialog
      open={permission !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Limiter l’accès au réseau ${permission?.label ?? ''}`}
      size="md"
    >
      <div className="space-y-3">
        {codes.length > 0 ? (
          <>
            <p className="text-sm">Le compte voit, traite et reçoit uniquement les demandes de ce réseau situées dans&nbsp;:</p>
            <div className="flex flex-wrap gap-2">
              {codes.map((code, index) => (
                <Tag
                  key={code}
                  dismissible
                  small
                  nativeButtonProps={{
                    onClick: () => onChange(codes.length > 1 ? codes.filter((other) => other !== code) : null),
                    title: 'Retirer',
                    type: 'button',
                  }}
                >
                  {labels[index] ?? code}
                </Tag>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm">
            Aucune limite&nbsp;: le compte voit, traite et reçoit les demandes de tout le réseau. Ajoutez des communes ou des
            arrondissements pour le limiter à un secteur.
          </p>
        )}
        <PermissionAutocomplete
          availableTypes={['commune']}
          includeArrondissements
          onAdd={({ resource_id }) => !codes.includes(resource_id) && onChange([...codes, resource_id])}
        />
      </div>
    </Dialog>
  );
}

export default NetworkTerritoryDialog;
