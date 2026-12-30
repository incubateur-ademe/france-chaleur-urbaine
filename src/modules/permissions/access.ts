import { z } from 'zod';

import { networkTypes } from '@/modules/reseaux/constants';
import type { UserRole } from '@/types/enum/UserRole';

import { isNetworkPermissionType as isNetwork, MAX_PERMISSIONS_PER_USER, type Permission, territoryPermissionResourceTypes } from './types';

export const canRequestAccess = (structure?: string | null) => structure !== 'bureau_etudes' && structure !== 'bailleur_social';
export const canViewOwnDemands = (user: { role: UserRole; structure_type?: string | null }) =>
  user.role !== 'professionnel' || user.structure_type !== 'bureau_etudes';
export function getEffectiveRcuAccess(role: UserRole, permission: Pick<Permission, 'type' | 'rcu_access'>) {
  if (role === 'ccrt') {
    return 'none';
  }
  return (
    permission.rcu_access ??
    (role === 'collectivite' && !isNetwork(permission.type) && permission.type !== 'organization' ? 'read' : 'write')
  );
}
export const getEffectiveRenewableAccess = (role: UserRole, permission: Pick<Permission, 'renewable_access'>) =>
  permission.renewable_access ?? (role === 'ccrt' ? 'write' : 'none');
export const canManageNetwork = (role: UserRole, permission: Permission) =>
  isNetwork(permission.type) && getEffectiveRcuAccess(role, permission) === 'write';

export const accessLevels = ['none', 'read', 'write'] as const;
export const accessLabels = { none: 'Aucun accès', read: 'Consulter', write: 'Répondre' };
const zScopeTarget = z
  .object({
    resource_id: z.string().regex(/^[A-Za-z0-9-]{1,20}$/),
    type: z.enum([...networkTypes, ...territoryPermissionResourceTypes]),
  })
  .refine((p) => !isNetwork(p.type) || /^[1-9]\d{0,8}$/.test(p.resource_id), 'Réseau invalide');
const zScope = zScopeTarget
  .safeExtend({ rcu_access: z.enum(accessLevels), renewable_access: z.enum(accessLevels) })
  .refine((p) => p.rcu_access !== 'none' || p.renewable_access !== 'none', 'Choisissez au moins un droit.')
  .refine((p) => !isNetwork(p.type) || p.renewable_access === 'none', 'Réseau invalide');

export { isNetwork };
export const zAccessRequest = z.object({
  comment: z.string().trim().max(1000).default(''),
  scopes: z
    .array(zScope)
    .min(1)
    .max(MAX_PERMISSIONS_PER_USER)
    .refine((items) => new Set(items.map((p) => `${p.type}:${p.resource_id}`)).size === items.length, 'Périmètre en double'),
});
export const zReferral = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
});
export const zNetworkTarget = z.object({ resource_id: z.string().regex(/^[1-9]\d{0,8}$/), type: z.enum(networkTypes) });
export const referralLevels = ['read', 'write'] as const;
export const zReferralRequest = zScopeTarget.safeExtend({
  contact: zReferral,
  rcu_access: z.enum(referralLevels),
});
export type Referral = z.infer<typeof zReferral>;
export type AccessRequest = z.infer<typeof zAccessRequest>;
export type Scope = AccessRequest['scopes'][number];
export type ReviewedScope = Scope & { label: string; decision?: 'approved' | 'rejected'; reviewer?: string };
export const zReview = z
  .object({
    approve: z.boolean(),
    id: z.uuid(),
    index: z.number().int().nonnegative().optional(),
  })
  .refine((input) => input.approve || input.index !== undefined);
