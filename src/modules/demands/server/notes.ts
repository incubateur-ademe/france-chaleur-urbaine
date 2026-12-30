import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { demandAccessRoute, router } from '@/modules/trpc/server';
import { kdb } from '@/server/db/kysely';

import { ensureUserCanProcessDemand } from './helpers';

const target = z.object({ demandId: z.uuid() });
const noteRoute = demandAccessRoute.input(target).use(async ({ ctx, input, next }) => {
  await ensureUserCanProcessDemand(ctx, input.demandId);
  return next({ ctx });
});
const forbidden = () =>
  new TRPCError({ code: 'FORBIDDEN', message: 'Cette note ne peut être modifiée que par son auteur ou un administrateur.' });
export const notesRouter = router({
  list: noteRoute.query(async ({ ctx, input }) => {
    const notes = await kdb
      .selectFrom('demand_notes as n')
      .leftJoin('users as u', 'u.id', 'n.author_id')
      .select(['n.id', 'n.body', 'n.author_id', 'n.created_at', 'n.updated_at', 'u.email'])
      .where('n.demand_id', '=', input.demandId)
      .orderBy('n.created_at', 'desc')
      .execute();
    return notes.map(({ author_id, email, ...note }) => ({
      ...note,
      canEdit: ctx.user.role === 'admin' || author_id === ctx.user.id,
      email: ctx.anonymize ? 'Anonyme' : email,
    }));
  }),
  remove: noteRoute.input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    await kdb
      .deleteFrom('demand_notes')
      .where('id', '=', input.id)
      .where('demand_id', '=', input.demandId)
      .$if(ctx.user.role !== 'admin', (q) => q.where('author_id', '=', ctx.user.id))
      .returning('id')
      .executeTakeFirstOrThrow(forbidden);
  }),
  save: noteRoute.input(z.object({ body: z.string().trim().min(1).max(250), id: z.uuid().optional() })).mutation(async ({ ctx, input }) => {
    if (!input.id) {
      await kdb.insertInto('demand_notes').values({ author_id: ctx.user.id, body: input.body, demand_id: input.demandId }).execute();
      return;
    }
    await kdb
      .updateTable('demand_notes')
      .set({ body: input.body, updated_at: new Date() })
      .where('id', '=', input.id)
      .where('demand_id', '=', input.demandId)
      .$if(ctx.user.role !== 'admin', (q) => q.where('author_id', '=', ctx.user.id))
      .returning('id')
      .executeTakeFirstOrThrow(forbidden);
  }),
});
