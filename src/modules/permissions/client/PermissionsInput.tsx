import { useState } from 'react';

import Button from '@/components/ui/Button';
import trpc from '@/modules/trpc/client';

import type { Permission, PermissionType } from '../types';
import BulkAddNetworksDialog from './BulkAddNetworksDialog';
import PermissionAutocomplete from './PermissionAutocomplete';
import PermissionTags, { withTerritoryCodes } from './PermissionTags';

type PermissionsInputProps = {
  availableTypes: readonly PermissionType[];
  onChange: (permissions: Permission[]) => void;
  value: Permission[];
};

/**
 * Controlled permissions editor with autocomplete search and DSFR dismissible tags.
 * No tRPC mutations — used for impersonation and user creation.
 */
const PermissionsInput = ({ value, onChange, availableTypes }: PermissionsInputProps) => {
  const [bulkOpen, setBulkOpen] = useState(false);
  const supportsNetworks = availableTypes.includes('reseau_de_chaleur');

  const resolvedLabels = trpc.permissions.resolveLabels.useQuery(value, {
    enabled: value.length > 0,
  });

  // the resolved permissions carry the names of the network and of its territories; the value alone is shown until they load
  const resolvedByKey = new Map(resolvedLabels.data?.map((resolved) => [`${resolved.type}:${resolved.resource_id}`, resolved]) ?? []);

  const handleAdd = (permission: Permission) => {
    const exists = value.some((p) => p.type === permission.type && p.resource_id === permission.resource_id);
    if (!exists) {
      onChange([...value, permission]);
    }
  };

  const handleBulkAdd = (permissions: Permission[]) => {
    const existingKeys = new Set(value.map((p) => `${p.type}:${p.resource_id}`));
    const toAdd = permissions.filter((p) => !existingKeys.has(`${p.type}:${p.resource_id}`));
    if (toAdd.length > 0) {
      onChange([...value, ...toAdd]);
    }
  };

  const handleRemove = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  const handleRestrict = (index: number, territoryCodes: string[] | null) => {
    onChange(value.map((permission, i) => (i === index ? withTerritoryCodes(permission, territoryCodes) : permission)));
  };

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <PermissionTags
          permissions={value.map((permission) => ({ ...resolvedByKey.get(`${permission.type}:${permission.resource_id}`), ...permission }))}
          onRemove={handleRemove}
          onRestrict={handleRestrict}
        />
      )}

      <PermissionAutocomplete availableTypes={availableTypes} onAdd={handleAdd} />

      {supportsNetworks && (
        <>
          <div className="flex justify-end">
            <Button type="button" priority="tertiary" size="small" iconId="fr-icon-add-line" onClick={() => setBulkOpen(true)}>
              Ajout en masse par ID SNCU
            </Button>
          </div>
          <BulkAddNetworksDialog open={bulkOpen} onOpenChange={setBulkOpen} existingPermissions={value} onAdd={handleBulkAdd} />
        </>
      )}
    </div>
  );
};

export default PermissionsInput;
