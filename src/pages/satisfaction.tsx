import type { GetServerSidePropsContext } from 'next';
import { z } from 'zod';

import SimplePage from '@/components/shared/page/SimplePage';
import Section from '@/components/ui/Section';
import { ContactCheckAnswer, type ContactCheckAnswerProps } from '@/modules/demand-contact-check/client/ContactCheckAnswer';
import { isContactCheckTokenKnown, recordContactCheckAnswer } from '@/modules/demand-contact-check/server/demandeur-answer';

/**
 * Page opened by the two links of the contact check email (« have you been contacted? »).
 */
function Satisfaction(props: ContactCheckAnswerProps) {
  return (
    <SimplePage noIndex>
      <Section>
        <ContactCheckAnswer {...props} />
      </Section>
    </SimplePage>
  );
}

// parameters of the links sent since the former satisfaction survey: kept so that every email already sent still works
const zContactCheckQuery = z.object({
  id: z.uuid(),
  satisfaction: z.enum(['true', 'false']),
});

/**
 * Never fails: an incomplete link or an unknown token renders the page with its « link no longer valid » message.
 * A « yes » is recorded here, when the link is opened; a « no » is only recorded once confirmed on the page.
 */
export const getServerSideProps = async (context: GetServerSidePropsContext): Promise<{ props: ContactCheckAnswerProps }> => {
  const query = zContactCheckQuery.safeParse(context.query);
  if (!query.success) {
    return { props: { token: null } };
  }
  const linkAnswer = query.data.satisfaction === 'true';
  const isKnown = linkAnswer ? await recordContactCheckAnswer(query.data.id, true) : await isContactCheckTokenKnown(query.data.id);

  return { props: isKnown ? { linkAnswer, token: query.data.id } : { token: null } };
};

export default Satisfaction;
