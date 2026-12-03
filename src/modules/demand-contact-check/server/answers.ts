import * as Sentry from '@sentry/nextjs';
import { TRPCError } from '@trpc/server';
import type { z } from 'zod';

import { createEvent } from '@/modules/events/server/service';
import { kdb } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';

import type { zAddContactCheckCommentInput, zSubmitContactCheckAnswerInput } from '../constants';
import { type DemandRef, demandTables } from './demand-state';
import { remindPeopleInCharge } from './gestionnaire-and-ccrt-reminder';

/** Whether the token of an answer link still matches a demand: lets the page say so instead of failing on a click. */
export const isContactCheckTokenKnown = async (token: string) => (await findDemandByToken(token)) !== null;

/**
 * Records whether the requester has been contacted (the token of the email link is the only credential).
 * A « no » reminds the people in charge of the demand, once per demand; a failed reminder never fails the answer.
 * Returns false when the token matches no demand.
 */
export const recordContactCheckAnswer = async (token: string, contacted: boolean) => {
  const demand = await findDemandByToken(token);
  if (!demand) {
    return false;
  }

  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ requester_contacted: contacted, updated_at: new Date() })
    .where('id', '=', demand.id)
    .execute();
  await createEvent({
    context_id: demand.id,
    context_type: demand.kind,
    data: { recontacted: contacted },
    type: 'demand_satisfaction_submitted',
  });

  if (!contacted) {
    await remindPeopleInCharge(demand).catch((error) => {
      Sentry.captureException(error, { tags: { demand_id: demand.id } });
      logger.error('contact check reminder failed', { demand_id: demand.id, error });
    });
  }
  return true;
};

/** Requester: answers the contact check from the page (see `recordContactCheckAnswer`). */
export const submitContactCheckAnswer = async ({ token, contacted }: z.infer<typeof zSubmitContactCheckAnswerInput>) => {
  if (!(await recordContactCheckAnswer(token, contacted))) {
    throw linkNoLongerValid();
  }
};

/** Requester: adds a free comment after answering the contact check. */
export const addContactCheckComment = async ({ token, comment }: z.infer<typeof zAddContactCheckCommentInput>) => {
  const demand = await findDemandByToken(token);
  if (!demand) {
    throw linkNoLongerValid();
  }

  await kdb
    .updateTable(demandTables[demand.kind])
    .set({ requester_contact_comment: comment, updated_at: new Date() })
    .where('id', '=', demand.id)
    .execute();
  await createEvent({
    context_id: demand.id,
    context_type: demand.kind,
    data: { comment },
    type: 'demand_satisfaction_comment_submitted',
  });
};

/** The token of the links sent to the requester is the only credential of an answer. */
const findDemandByToken = async (token: string): Promise<DemandRef | null> => {
  const [demand, renewableHeatDemand] = await Promise.all([
    kdb.selectFrom('demands').select('id').where('requester_token', '=', token).where('deleted_at', 'is', null).executeTakeFirst(),
    kdb.selectFrom('demands_chaleur_renouvelable').select('id').where('requester_token', '=', token).executeTakeFirst(),
  ]);
  if (demand) {
    return { id: demand.id, kind: 'demand' };
  }
  return renewableHeatDemand ? { id: renewableHeatDemand.id, kind: 'ccrt_demand' } : null;
};

const linkNoLongerValid = () => new TRPCError({ code: 'NOT_FOUND', message: 'Ce lien n’est plus valide.' });
