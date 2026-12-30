import { TRPCError } from '@trpc/server';
import { hash } from 'bcryptjs';
import type { Selectable } from 'kysely';
import type { z } from 'zod';

import { signResetToken } from '@/modules/auth/server/reset-token';
import { sendEmailTemplate } from '@/modules/email';
import { createUserEvent } from '@/modules/events/server/service';
import { type DB, kdb } from '@/server/db/kysely';
import { generateRandomToken } from '@/utils/random';

import {
  accessLabels,
  canRequestAccess,
  getEffectiveRcuAccess,
  getEffectiveRenewableAccess,
  isNetwork,
  type ReviewedScope,
  type zReview,
} from '../access';
import { MAX_PERMISSIONS_PER_USER } from '../types';

type Request = Selectable<DB['access_requests']>;
const invalid = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message });

async function grant(db: typeof kdb, request: Request, approved: ReviewedScope[], reviewer: string) {
  const contact = request.contact;
  if (contact) {
    await db
      .insertInto('users')
      .values({
        ...contact,
        activation_token: generateRandomToken(),
        password: await hash(generateRandomToken(), 10),
        reset_token: generateRandomToken(),
        role: approved.some((scope) => isNetwork(scope.type)) ? 'gestionnaire' : 'collectivite',
        status: 'pending_email_confirmation',
      })
      .onConflict((oc) => oc.column('email').doNothing())
      .execute();
  }
  const user = await db
    .selectFrom('users')
    .select(['id', 'role', 'email', 'structure_type'])
    .$if(!!contact, (q) => q.where('email', '=', contact!.email))
    .$if(!contact, (q) => q.where('id', '=', request.requester_id))
    .where('deleted_at', 'is', null)
    .forUpdate()
    .executeTakeFirstOrThrow();
  if (user.role === 'professionnel' && !canRequestAccess(user.structure_type)) {
    throw invalid('Un bureau d’études ou un bailleur ne peut pas obtenir de périmètre. Refusez cette demande d’accès.');
  }
  const network = approved.some((p) => isNetwork(p.type));
  const rcu = approved.some((p) => p.rcu_access !== 'none');
  if (user.role === 'professionnel' || (user.role === 'ccrt' && rcu)) {
    if (user.role === 'ccrt') {
      await db
        .updateTable('user_permissions')
        .set({ rcu_access: 'none', renewable_access: 'write' })
        .where('user_id', '=', user.id)
        .where('renewable_access', 'is', null)
        .execute();
    }
    await db
      .updateTable('users')
      .set({
        role: rcu && user.structure_type === 'collectivite' ? 'collectivite' : network ? 'gestionnaire' : rcu ? 'collectivite' : 'ccrt',
      })
      .where('id', '=', user.id)
      .execute();
  }
  const current = await db.selectFrom('user_permissions').selectAll().where('user_id', '=', user.id).forUpdate().execute();
  let total = current.length;
  for (const { type, resource_id, rcu_access, renewable_access } of approved) {
    const old = current.find((p) => p.type === type && p.resource_id === resource_id);
    if (!old) {
      if (++total > MAX_PERMISSIONS_PER_USER) {
        throw invalid('Le nombre maximal de permissions est atteint.');
      }
      await db.insertInto('user_permissions').values({ rcu_access, renewable_access, resource_id, type, user_id: user.id }).execute();
    } else {
      // Extensions preserve existing rights and any geographical restriction.
      const merge = (a: typeof rcu_access, b: typeof rcu_access) =>
        a === 'write' || b === 'write' ? 'write' : a === 'read' || b === 'read' ? 'read' : 'none';
      await db
        .updateTable('user_permissions')
        .set({
          rcu_access: merge(getEffectiveRcuAccess(user.role, old), rcu_access),
          renewable_access: merge(getEffectiveRenewableAccess(user.role, old), renewable_access),
        })
        .where('id', '=', old.id)
        .execute();
    }
  }
  await createUserEvent(
    {
      author_id: reviewer,
      context_id: user.id,
      context_type: 'user',
      data: { added: approved.map(({ type, resource_id }) => ({ resource_id, type })), removed: [], user_email: user.email },
      type: 'user_permissions_updated',
    },
    db
  );
}

// The decision commits first. A failed delivery stays in the queue and can be retried without granting twice.
async function notifyDecision(id: string) {
  await kdb.transaction().execute(async (tx) => {
    const request = await tx.selectFrom('access_requests').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
    if (!request.completed_at || request.notified_at) {
      return;
    }
    const contact = request.contact;
    const user = await tx
      .selectFrom('users')
      .select(['email', 'id', 'reset_token', 'activation_token'])
      .where('id', '=', request.requester_id)
      .executeTakeFirstOrThrow();
    const approved = request.scopes.some((s) => s.decision === 'approved');
    const recipient =
      contact && approved
        ? await tx
            .selectFrom('users')
            .select(['email', 'id', 'reset_token', 'activation_token'])
            .where('email', '=', contact.email)
            .executeTakeFirstOrThrow()
        : user;
    const token =
      contact && approved && recipient.activation_token && recipient.reset_token
        ? signResetToken(recipient.email, recipient.reset_token)
        : undefined;
    const decisions = request.scopes.map((s) => ({
      approved: s.decision === 'approved',
      label: s.label,
      rights: [
        s.rcu_access !== 'none' && `Raccordement · ${accessLabels[s.rcu_access]}`,
        s.renewable_access !== 'none' && `Chaleur renouvelable · ${accessLabels[s.renewable_access]}`,
      ]
        .filter(Boolean)
        .join(' / '),
    }));
    await sendEmailTemplate(
      'auth.utilisateur.perimetre',
      { email: recipient.email, id: recipient.id },
      { decisions, token },
      { onExcluded: 'skip', userId: recipient.id }
    );
    await tx.updateTable('access_requests').set({ notified_at: new Date() }).where('id', '=', id).execute();
  });
}

export async function reviewAccessRequest(input: z.infer<typeof zReview>, reviewer: string) {
  await kdb.transaction().execute(async (tx) => {
    const request = await tx.selectFrom('access_requests').selectAll().where('id', '=', input.id).forUpdate().executeTakeFirstOrThrow();
    if (request.completed_at) {
      return;
    }
    if (input.index !== undefined && (!request.scopes[input.index] || request.scopes[input.index].decision)) {
      throw invalid('Ce périmètre a déjà été examiné ou est introuvable.');
    }
    const scopes = request.scopes.map(
      (s, i): ReviewedScope =>
        s.decision || (input.index !== undefined && input.index !== i)
          ? s
          : { ...s, decision: input.approve ? 'approved' : 'rejected', reviewer }
    );
    const complete = scopes.every((s) => s.decision);
    const approved = scopes.filter((s) => s.decision === 'approved');
    if (complete && approved.length) {
      await grant(tx, request, approved, reviewer);
    }
    await tx
      .updateTable('access_requests')
      .set({ completed_at: complete ? new Date() : null, scopes: JSON.stringify(scopes) })
      .where('id', '=', request.id)
      .execute();
  });
  await notifyDecision(input.id);
}
