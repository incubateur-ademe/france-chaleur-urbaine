import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { route, router } from '@/modules/trpc/server';

import { zAddContactCheckCommentInput, zSubmitContactCheckAnswerInput } from '../constants';
import { addContactCheckComment, submitContactCheckAnswer } from './demandeur-answer';

const publicWriteRoute = route.meta({ rateLimit: rateLimitPolicies.publicWrite });

/** Public routes: the token carried by the email link is the only credential. */
export const demandContactCheckRouter = router({
  addComment: publicWriteRoute.input(zAddContactCheckCommentInput).mutation(({ input }) => addContactCheckComment(input)),
  submitAnswer: publicWriteRoute.input(zSubmitContactCheckAnswerInput).mutation(({ input }) => submitContactCheckAnswer(input)),
});
