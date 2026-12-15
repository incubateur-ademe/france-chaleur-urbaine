import { route, router } from '@/modules/trpc/server';

import { zAddContactCheckCommentInput, zSubmitContactCheckAnswerInput } from '../constants';
import { addContactCheckComment, submitContactCheckAnswer } from './demandeur-answer';

/** Public routes: the token carried by the email link is the only credential. */
export const demandContactCheckRouter = router({
  addComment: route.input(zAddContactCheckCommentInput).mutation(({ input }) => addContactCheckComment(input)),
  submitAnswer: route.input(zSubmitContactCheckAnswerInput).mutation(({ input }) => submitContactCheckAnswer(input)),
});
