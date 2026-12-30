import Tag from '@codegouvfr/react-dsfr/Tag';
import { useState } from 'react';

import Button from '@/components/ui/Button';
import { networkTypes } from '@/modules/reseaux/constants';

import { accessLabels } from '../access';
import { getTerritoryRestrictionLabels, permissionTypeLabels } from '../constants';
import type { Permission, PermissionWithLabel } from '../types';
import NetworkTerritoryDialog from './NetworkTerritoryDialog';

type DisplayedPermission = Permission & Partial<Pick<PermissionWithLabel, 'label' | 'territory_labels'>>;

type PermissionTagsProps = {
  permissions: DisplayedPermission[];
  onRemove: (index: number) => void;
  /** Sets the territories a network permission is restricted to, null for the whole network. */
  onRestrict: (index: number, territoryCodes: string[] | null) => void;
};

/**
 * The permissions of an account as dismissible tags. A network permission comes with a button to restrict it to
 * communes or municipal arrondissements, and shows that restriction in its tag.
 */
function PermissionTags({ permissions, onRemove, onRestrict }: PermissionTagsProps) {
  const [restrictedIndex, setRestrictedIndex] = useState<number | null>(null);
  const restrictedPermission = restrictedIndex === null ? null : (permissions[restrictedIndex] ?? null);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {permissions.map((permission, index) => {
          const territoryLabels = getTerritoryRestrictionLabels(permission);
          return (
            <div key={`${permission.type}-${permission.resource_id}`} className="flex items-center">
              <Tag
                dismissible
                small
                nativeButtonProps={{
                  onClick: () => onRemove(index),
                  title: 'Supprimer',
                  type: 'button',
                }}
              >
                {permissionTypeLabels[permission.type]}&nbsp;: {permission.label ?? permission.resource_id}
                {permission.rcu_access && ` · Raccordement ${accessLabels[permission.rcu_access]}`}
                {permission.renewable_access &&
                  permission.renewable_access !== 'none' &&
                  ` · Chaleur renouvelable ${accessLabels[permission.renewable_access]}`}
                {territoryLabels && ` – limité à ${territoryLabels.join(', ')}`}
              </Tag>
              {networkTypes.some((networkType) => networkType === permission.type) && (
                <Button
                  type="button"
                  priority="tertiary no outline"
                  size="small"
                  iconId={territoryLabels ? 'ri-filter-2-fill' : 'ri-filter-2-line'}
                  title={territoryLabels ? 'Modifier le filtre par secteur' : 'Filtrer par secteur (communes, arrondissements)'}
                  onClick={() => setRestrictedIndex(index)}
                />
              )}
            </div>
          );
        })}
      </div>
      <NetworkTerritoryDialog
        permission={restrictedPermission}
        onClose={() => setRestrictedIndex(null)}
        onChange={(territoryCodes) => restrictedIndex !== null && onRestrict(restrictedIndex, territoryCodes)}
      />
    </>
  );
}

/** The permission with its territories replaced: restricted to the given ones, or covering the whole network again when null. */
export const withTerritoryCodes = <T extends DisplayedPermission>(permission: T, territoryCodes: string[] | null) => {
  const { territory_codes: _codes, territory_labels: _labels, ...unrestricted } = permission;
  return territoryCodes ? { ...unrestricted, territory_codes: territoryCodes } : unrestricted;
};

export default PermissionTags;
