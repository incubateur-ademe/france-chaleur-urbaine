import type { PermissionType, PermissionWithLabel } from './types';

export const permissionTypeLabels: Record<PermissionType, string> = {
  commune: 'Commune',
  custom_territory: 'Territoire personnalisé',
  departement: 'Département',
  epci: 'EPCI',
  ept: 'EPT',
  organization: 'Organisation',
  region: 'Région',
  reseau_de_chaleur: 'Réseau de chaleur',
  reseau_en_construction: 'En construction',
};

export const permissionTypeBadgeColors: Record<PermissionType, string> = {
  commune: 'bg-[#B6D7A8]',
  custom_territory: 'bg-[#F4CCCC]',
  departement: 'bg-[#A4C2F4]',
  epci: 'bg-[#D5A6E6]',
  ept: 'bg-[#F9CB9C]',
  organization: 'bg-[#1F7A8C] text-white',
  region: 'bg-[#FFE599]',
  reseau_de_chaleur: 'bg-[#48A21A] text-white',
  reseau_en_construction: 'bg-[#DA5DD5] text-white',
};

/** Names of the territories a network permission is restricted to (their codes while the names are not resolved), null when it covers the whole network. */
export const getTerritoryRestrictionLabels = (permission: Pick<PermissionWithLabel, 'territory_codes' | 'territory_labels'>) =>
  permission.territory_codes ? (permission.territory_labels ?? permission.territory_codes) : null;
