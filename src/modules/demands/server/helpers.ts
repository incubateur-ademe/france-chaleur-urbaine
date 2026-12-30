import * as Sentry from '@sentry/nextjs';
import { TRPCError } from '@trpc/server';
import type { Selectable } from 'kysely';
import { jsonBuildObject } from 'kysely/helpers/postgres';

import type { Context } from '@/modules/config/server/context-builder';
import {
  DEMAND_LOCK_REASON_FCR_DEMANDE_CREATED,
  type DemandLockReason,
  demandLockReasons,
  demandStatusDefault,
  normalizeHeatingEnergy,
  normalizeHeatingType,
} from '@/modules/demands/constants';
import { buildDemandForAccessQuery, buildDemandPermissionHoldersQuery } from '@/modules/permissions/server/demand-access';
import { canUserAccessDemand, type DemandForAccess, isUserResponsibleForDemand } from '@/modules/permissions/server/service';
import type { ProEligibilityTestHistoryEntry } from '@/modules/pro-eligibility-tests/types';
import type { NetworkType } from '@/modules/reseaux/constants';
import { type Demands, kdb, type ProEligibilityTestsAddresses, sql } from '@/server/db/kysely';
import { userRolesWithPermissionsHeatNetwork } from '@/types/enum/UserRole';

import type { AccessCounts } from '../types';
import { getEntityFromEligibilityType } from './eligibility';

/**
 * Sous-ensemble des champs de `pro_eligibility_tests_addresses` que `buildDemandQuery` expose réellement.
 */
type DemandTestAddress = Pick<
  Selectable<ProEligibilityTestsAddresses>,
  'id' | 'ban_address' | 'ban_valid' | 'source_address' | 'eligibility_history'
>;

type DemandForProcessCheck = DemandForAccess &
  Pick<Selectable<Demands>, 'id' | 'legacy_values'> & {
    lock_reason: DemandLockReason | null;
  };

export const selectDemandLockReason = () =>
  sql<DemandLockReason | null>`
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM demands_chaleur_renouvelable AS dcr
        WHERE dcr.origin_demand_id = ${sql.ref('demands.id')}
      )
        THEN ${DEMAND_LOCK_REASON_FCR_DEMANDE_CREATED}
      ELSE NULL
    END
  `.as('lock_reason');

export const ensureDemandIsNotLocked = (demand: { lock_reason: DemandLockReason | null }) => {
  if (demand.lock_reason) {
    throw new TRPCError({ code: 'FORBIDDEN', message: demandLockReasons[demand.lock_reason].errorMessage });
  }
};

const loadDemandForAccessOrThrow = async (demandId: string): Promise<DemandForAccess> =>
  buildDemandForAccessQuery(demandId).executeTakeFirstOrThrow(() => new TRPCError({ code: 'NOT_FOUND', message: 'Demande introuvable' }));

const loadDemandForProcessOrThrow = async (demandId: string): Promise<DemandForProcessCheck> =>
  buildDemandForAccessQuery(demandId)
    .select(['demands.id', 'demands.legacy_values'])
    .select(selectDemandLockReason())
    .executeTakeFirstOrThrow(() => new TRPCError({ code: 'NOT_FOUND', message: 'Demande introuvable' }));

/**
 * Garantit que la demande existe ET que l'utilisateur peut la **consulter**. Les notes et les emails exigent le droit de traitement.
 * Lève NOT_FOUND si introuvable, FORBIDDEN si pas d'accès. Admin : NOT_FOUND uniquement (bypass auth).
 * Retourne la demande chargée pour éviter une seconde lecture après le contrôle d'accès.
 */
export const ensureUserCanAccessDemand = async (ctx: Context, demandId: string): Promise<DemandForAccess> => {
  const demand = await loadDemandForAccessOrThrow(demandId);
  if (ctx.user.role === 'admin') {
    return demand;
  }
  const permissions = await ctx.getPermissions();
  if (!canUserAccessDemand(ctx.user, permissions, demand)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Demande hors de votre périmètre' });
  }
  return demand;
};

/**
 * Garantit que la demande existe ET que l'utilisateur peut la **traiter** (statut, contact, commentaire, mail).
 * Lève NOT_FOUND si introuvable, FORBIDDEN si pas responsable. Admin : NOT_FOUND uniquement (bypass auth).
 */
export const ensureUserCanProcessDemand = async (ctx: Context, demandId: string): Promise<DemandForProcessCheck> => {
  const demand = await loadDemandForProcessOrThrow(demandId);
  if (ctx.user.role === 'admin') {
    return demand;
  }
  const permissions = await ctx.getPermissions();
  if (!isUserResponsibleForDemand(ctx.user, permissions, demand)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Demande hors de votre périmètre de traitement' });
  }
  ensureDemandIsNotLocked(demand);
  return demand;
};

/**
 * Requête de base pour les demandes, jointe avec le test d'adresse associé (exposé comme `testAddress`)
 * et enrichie avec les infos du réseau affecté (`network_name`, `network_sncu_id`)
 * et les compteurs d'utilisateurs ayant accès à la demande (`access_counts`, par rôle, hors admin).
 *
 * Note : `is_responsible` est calculé côté JS via `isUserResponsibleForDemand` après requête, jamais en SQL.
 * Raison : `ctx.getPermissions()` retourne les permissions du JWT (impostune-aware) ; lire `user_permissions`
 * en SQL contournerait l'impostune et donnerait des résultats incohérents.
 *
 * Perf : `access_counts` est pré-agrégé via une CTE plutôt qu'un sous-select corrélé, ce qui évite
 * que PG exécute le calcul une fois par demande. Les couples demande / permission viennent de
 * `buildDemandPermissionHoldersQuery` (une jointure par type de permission).
 */
export const buildDemandQuery = () => {
  // Extraits typés des champs JSON `pending_assignment_change` (réutilisés dans plusieurs joins).
  const pendingNetworkId = sql<number>`(demands.pending_assignment_change->>'network_id')::int`;
  const pendingNetworkType = sql<NetworkType>`demands.pending_assignment_change->>'network_type'`;
  const pendingAuthorId = sql<string>`(demands.pending_assignment_change->>'author_id')::uuid`;

  return kdb
    .with('demand_permission_holders', () => buildDemandPermissionHoldersQuery())
    .with('access_counts_by_demand', (eb) =>
      eb
        .selectFrom('demand_permission_holders as holder')
        .innerJoin('users as u', 'u.id', 'holder.user_id')
        .where('u.active', '=', true)
        .where('u.role', 'in', userRolesWithPermissionsHeatNetwork)
        .groupBy('holder.demand_id')
        .select((eb) => [
          eb.ref('holder.demand_id').as('demand_id'),
          jsonBuildObject({
            // distinct: an account holding several permissions that open the demand is one access holder
            alec: eb.fn.count<number>('u.id').distinct().filterWhere('u.role', '=', 'alec'),
            collectivite: eb.fn.count<number>('u.id').distinct().filterWhere('u.role', '=', 'collectivite'),
            gestionnaire: eb.fn.count<number>('u.id').distinct().filterWhere('u.role', '=', 'gestionnaire'),
          }).as('access_counts'),
        ])
    )
    .selectFrom('demands')
    .innerJoin('pro_eligibility_tests_addresses', (j) =>
      j
        .onRef('pro_eligibility_tests_addresses.demand_id', '=', 'demands.id')
        // Implied by the join, stated for the planner: on a foreign key it ignores that 99.5 % of the addresses have no
        // demand and expects 200 addresses per demand. Without it the estimated cost is 300 times too high, enough to
        // set off the JIT compilation (2 to 3 s per call) on a database where it is enabled.
        .on('pro_eligibility_tests_addresses.demand_id', 'is not', null)
    )
    .leftJoin('reseaux_de_chaleur as rdc', (j) =>
      j.onRef('rdc.id_fcu', '=', 'demands.network_id').on('demands.network_type', '=', 'reseau_de_chaleur')
    )
    .leftJoin('zones_et_reseaux_en_construction as zrc', (j) =>
      j.onRef('zrc.id_fcu', '=', 'demands.network_id').on('demands.network_type', '=', 'reseau_en_construction')
    )
    .leftJoin('reseaux_de_chaleur as pending_rdc', (j) =>
      j.on('pending_rdc.id_fcu', '=', pendingNetworkId).on(pendingNetworkType, '=', 'reseau_de_chaleur')
    )
    .leftJoin('zones_et_reseaux_en_construction as pending_zrc', (j) =>
      j.on('pending_zrc.id_fcu', '=', pendingNetworkId).on(pendingNetworkType, '=', 'reseau_en_construction')
    )
    .leftJoin('access_counts_by_demand as acbd', 'acbd.demand_id', 'demands.id')
    .selectAll('demands')
    .select((eb) => [
      eb.fn.coalesce('rdc.nom_reseau', 'zrc.nom_reseau').as('network_name'),
      eb.fn.coalesce('rdc.organization_id', 'zrc.organization_id').as('network_organization_id'),
      eb.ref('rdc.Identifiant reseau').as('network_sncu_id'),
      eb.fn.coalesce('pending_rdc.nom_reseau', 'pending_zrc.nom_reseau').as('pending_assignment_name'),
      eb.ref('pending_rdc.Identifiant reseau').as('pending_assignment_sncu_id'),
      // a subquery, not a join: `users.deleted_at` would make the callers' filters on `deleted_at` ambiguous
      eb.selectFrom('users').select('users.email').where('users.id', '=', pendingAuthorId).as('pending_assignment_author_email'),
      selectDemandLockReason(),
      jsonBuildObject({
        ban_address: eb.ref('pro_eligibility_tests_addresses.ban_address'),
        ban_valid: eb.ref('pro_eligibility_tests_addresses.ban_valid'),
        eligibility_history: eb.ref('pro_eligibility_tests_addresses.eligibility_history'),
        id: eb.ref('pro_eligibility_tests_addresses.id'),
        source_address: eb.ref('pro_eligibility_tests_addresses.source_address'),
      }).as('testAddress'),
      eb.fn
        .coalesce(
          eb.ref('acbd.access_counts'),
          jsonBuildObject({ alec: sql<number>`0`, collectivite: sql<number>`0`, gestionnaire: sql<number>`0` })
        )
        .as('access_counts'),
    ])
    .where('demands.deleted_at', 'is', null);
};

/**
 * Récupère une demande par id avec son test d'adresse joint.
 */
export const getDemandById = async (demandId: string) => {
  return buildDemandQuery()
    .where('demands.id', '=', demandId)
    .executeTakeFirstOrThrow(() => new Error('Demande non trouvée'));
};

/**
 * Résout le nom et l'identifiant SNCU d'un réseau à partir de son type et son id_fcu.
 * Renvoie des nulls si le réseau n'existe plus (ou n'a jamais existé).
 */
export const resolveNetworkInfo = async (
  networkType: NetworkType,
  networkId: number
): Promise<{ network_name: string | null; network_sncu_id: string | null }> => {
  if (networkType === 'reseau_de_chaleur') {
    const reseau = await kdb
      .selectFrom('reseaux_de_chaleur')
      .select([sql<string | null>`"Identifiant reseau"`.as('sncu_id'), 'nom_reseau'])
      .where('id_fcu', '=', networkId)
      .executeTakeFirst();
    return { network_name: reseau?.nom_reseau ?? null, network_sncu_id: reseau?.sncu_id ?? null };
  }
  // an extension carries the SNCU of its parent network (copied by the linked fields sync)
  const reseau = await kdb
    .selectFrom('zones_et_reseaux_en_construction')
    .select(['nom_reseau', 'Identifiant reseau'])
    .where('id_fcu', '=', networkId)
    .executeTakeFirst();
  return { network_name: reseau?.nom_reseau ?? null, network_sncu_id: reseau?.['Identifiant reseau'] ?? null };
};

/**
 * Enrichit une demande pour l'affichage côté gestionnaire :
 * normalisation du chauffage, historique d'éligibilité augmenté, flag `haut_potentiel`.
 * `access_counts` (compteurs d'accès par rôle, fournis par `buildDemandQuery`) est passé tel quel.
 * Les colonnes de la vérification du contact (réponse du demandeur, jeton de ses liens) ne sont pas exposées.
 */
export const enrichDemandForGestionnaire = <T extends Selectable<Demands>>({
  demand: {
    legacy_values,
    access_counts,
    acquisition: _acquisition,
    awareness_source: _awarenessSource,
    awareness_detail: _awarenessDetail,
    handled_at: _handledAt,
    requester_contact_comment: _requesterContactComment,
    requester_contacted: _requesterContacted,
    requester_token: _requesterToken,
    sent_emails: _sentEmails,
    ...demand
  },
  testAddress,
  canProcess = true,
}: {
  canProcess?: boolean;
  demand: T & { access_counts: AccessCounts };
  testAddress: DemandTestAddress | null;
}) => {
  const history = testAddress?.eligibility_history as ProEligibilityTestHistoryEntry[] | undefined;
  const augmentedHistory = (history || []).map((entry) => {
    return {
      ...entry,
      eligibility: {
        ...entry.eligibility,
        entity: getEntityFromEligibilityType(entry.eligibility?.type),
      },
    };
  });

  const lastEligibility = augmentedHistory?.[augmentedHistory.length - 1];
  legacy_values['en PDP'] = lastEligibility?.eligibility?.type.includes('dans_pdp') ? 'Oui' : 'Non';
  legacy_values.Status ??= demandStatusDefault;

  const rawHeatingEnergy = legacy_values['Mode de chauffage'];
  if (rawHeatingEnergy) {
    const normalizedHeatingEnergy = normalizeHeatingEnergy(rawHeatingEnergy);
    if (normalizedHeatingEnergy) {
      legacy_values['Mode de chauffage'] = normalizedHeatingEnergy;
    } else {
      Sentry.captureMessage(`Valeur "Mode de chauffage" non reconnue: "${rawHeatingEnergy}"`, {
        extra: { demandId: demand.id, rawValue: rawHeatingEnergy },
        level: 'error',
      });
    }
  }

  const rawHeatingType = legacy_values['Type de chauffage'];
  if (rawHeatingType) {
    const normalizedHeatingType = normalizeHeatingType(rawHeatingType);
    if (normalizedHeatingType) {
      legacy_values['Type de chauffage'] = normalizedHeatingType;
    } else {
      Sentry.captureMessage(`Valeur "Type de chauffage" non reconnue: "${rawHeatingType}"`, {
        extra: { demandId: demand.id, rawValue: rawHeatingType },
        level: 'error',
      });
    }
  }

  const isParis = demand.departement_code === '75';
  const distanceThreshold = isParis ? 60 : 100;
  const isHautPotentiel =
    legacy_values['Type de chauffage'] === 'Collectif' &&
    ((legacy_values['Distance au réseau'] || 10000000) < distanceThreshold ||
      (legacy_values.Logement || 0) >= 100 ||
      legacy_values.Structure === 'Tertiaire');

  if (!canProcess) {
    Object.assign(demand, {
      comment_fcu: null,
      comment_gestionnaire: null,
      pending_assignment_author_email: null,
      pending_assignment_change: null,
      pending_assignment_name: null,
      pending_assignment_sncu_id: null,
      unrealizable_detail: null,
    });
    legacy_values['Emails envoyés'] = undefined;
    legacy_values.Commentaires_internes_FCU = undefined;
    legacy_values.Commentaire = undefined;
  }
  return {
    access_counts,
    haut_potentiel: isHautPotentiel,
    ...legacy_values,
    ...demand,
    testAddress: {
      ...testAddress,
      eligibility: lastEligibility?.eligibility,
      eligibility_history: augmentedHistory,
    },
  };
};

/**
 * Enrichit une demande pour l'affichage côté admin :
 * idem gestionnaire + réponse et commentaire du demandeur à la vérification du contact.
 */
export const enrichDemandForAdmin = <T extends Selectable<Demands>>({
  demand,
  testAddress,
}: {
  demand: T & { access_counts: AccessCounts };
  testAddress: DemandTestAddress | null;
}) => {
  return {
    ...enrichDemandForGestionnaire({ demand, testAddress }),
    awareness_detail: demand.awareness_detail,
    awareness_source: demand.awareness_source,
    requester_contact_comment: demand.requester_contact_comment,
    requester_contacted: demand.requester_contacted,
  };
};

const simpleHash = (str: string): number => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 10000;
};

/**
 * Anonymise un email (mode démo / anonymisation) en gardant un identifiant stable.
 */
export const anonymizeEmail = (email: string | undefined): string => {
  if (!email) {
    return 'anonyme@example.com';
  }
  const hash = simpleHash(email);
  return `utilisateur${hash}@exemple.fr`;
};

/**
 * Anonymise un nom ou prénom en gardant uniquement la première lettre.
 */
export const anonymizeName = (name: string | undefined): string => {
  if (!name) {
    return '***';
  }
  return `${name.charAt(0)}***`;
};

/**
 * Retourne un numéro de téléphone masqué (mode démo / anonymisation).
 */
export const anonymizePhone = (): string => {
  return '06 ** ** ** **';
};
