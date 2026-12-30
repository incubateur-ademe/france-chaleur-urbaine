import { TRPCError } from '@trpc/server';

import type { kdb } from '@/server/db/kysely';

import { type AccessRequest, canRequestAccess, type Referral } from '../access';
import { resolvePermissionsWithLabels } from './search';
export async function submitAccessRequest(
  db: typeof kdb,
  requesterId: string,
  kind: 'registration' | 'extension' | 'referral',
  input: AccessRequest,
  contact?: Referral
) {
  const account = await db.selectFrom('users').select(['role', 'structure_type']).where('id', '=', requesterId).executeTakeFirstOrThrow();
  if (account.role === 'professionnel' && !canRequestAccess(account.structure_type)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Votre structure ne peut pas demander de périmètre.' });
  }
  const labels = await resolvePermissionsWithLabels(input.scopes);
  const scopes = input.scopes.map((scope, index) => {
    const label = labels[index].label;
    if (label === scope.resource_id || label === 'Réseau inconnu') {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Périmètre introuvable. Actualisez votre sélection.' });
    }
    return { ...scope, label };
  });
  await db
    .insertInto('access_requests')
    .values({
      comment: input.comment,
      contact: contact ? JSON.stringify(contact) : null,
      kind,
      requester_id: requesterId,
      scopes: JSON.stringify(scopes),
    })
    .execute();
}
