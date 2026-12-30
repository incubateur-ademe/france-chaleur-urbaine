import { businessRules } from '@/modules/app/business-rules';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

import { groupOf } from '../groups';
import type { AdminDemand } from './demand-list';

export const adminQueues = [
  { key: 'a-valider', label: 'À valider', subtitle: 'Affectation réseau' },
  { key: 'reaffectation', label: 'Réaffectation en attente', subtitle: 'ALEC / CCRT / Gestionnaire / Collectivité' },
  { key: 'a-traiter', label: 'À traiter', subtitle: 'Aucun contact engagé' },
  { key: 'en-cours', label: 'En cours', subtitle: 'Suivi engagé' },
  { key: 'all', label: 'Toutes les demandes', subtitle: 'Historique complet' },
] as const;

export function inQueue(d: Pick<AdminDemand, 'validated' | 'pending_assignment_change' | 'Status'>, key: string) {
  if (key === 'all') {
    return true;
  }
  if (key === 'a-valider') {
    return !d.validated;
  }
  if (key === 'reaffectation') {
    return !!d.pending_assignment_change;
  }
  return d.validated && groupOf(d.Status) === key;
}

// Flag only the newer request, using the same address, email and time window as submission.
export function duplicateIds(demands: Pick<AdminDemand, 'id' | 'Mail' | 'Adresse' | 'created_at'>[]) {
  const duplicates = new Set<string>();
  const last = new Map<string, number>();
  for (const d of demands.toSorted((a, b) => +new Date(a.created_at) - +new Date(b.created_at))) {
    if (!d.Mail?.trim() || !d.Adresse?.trim()) {
      continue;
    }
    const key = JSON.stringify([d.Mail.trim().toLowerCase(), d.Adresse.trim().toLowerCase()]);
    const previous = last.get(key);
    const date = +new Date(d.created_at);
    if (previous !== undefined && date - previous < businessRules.demandDedupWindowDays.value * 86400000) {
      duplicates.add(d.id);
    }
    last.set(key, date);
  }
  return duplicates;
}

export const statusLabel = (d: AdminDemand) => d.Status || DEMANDE_STATUS.TO_PROCESS;
