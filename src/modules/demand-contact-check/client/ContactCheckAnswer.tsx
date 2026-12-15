import { Alert } from '@codegouvfr/react-dsfr/Alert';
import { useState } from 'react';

import Button from '@/components/ui/Button';
import Link from '@/components/ui/Link';
import { SectionContent, SectionTitle } from '@/components/ui/Section';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import trpc from '@/modules/trpc/client';

import { zAddContactCheckCommentInput } from '../constants';

export type ContactCheckAnswerProps =
  /** Incomplete link, or token matching no demand. */
  | { token: null }
  | {
      token: string;
      /** Answer carried by the link: a « yes » is already recorded when the page renders, a « no » waits for a confirmation. */
      linkAnswer: boolean;
    };

/**
 * Screen opened by the links of the contact check email. « Yes » concerns nobody else and is recorded as soon as the link is opened;
 * « no » emails the people in charge of the demand, so it is only recorded once confirmed with a button: mail scanners open
 * every link of an email. The optional comment comes after the answer in both cases.
 */
export function ContactCheckAnswer(props: ContactCheckAnswerProps) {
  const [isConfirmed, setIsConfirmed] = useState(false);
  const { mutate: submitAnswer, isPending } = trpc.demandContactCheck.submitAnswer.useMutation({ onSuccess: () => setIsConfirmed(true) });

  if (props.token === null) {
    return (
      <>
        <SectionTitle>Ce lien n'est plus valide</SectionTitle>
        <SectionContent>
          Le lien que vous avez suivi est incomplet, ou la demande à laquelle il se rapporte n'existe plus. Pour nous faire part d'un retour
          sur votre demande, écrivez-nous depuis la <Link href="/contact">page de contact</Link>.
        </SectionContent>
      </>
    );
  }

  return props.linkAnswer || isConfirmed ? (
    <>
      <SectionTitle>Merci pour votre retour&nbsp;!</SectionTitle>
      {!props.linkAnswer && (
        <SectionContent>
          Les délais de prise en charge peuvent être allongés quand les demandes sont nombreuses. N'hésitez pas à vérifier vos courriers
          indésirables&nbsp;: les messages concernant votre demande peuvent y arriver.
          <br />
          Nous relançons la structure en charge de votre demande afin que vous puissiez être recontacté(e) au plus vite. Nous vous
          remercions pour votre patience.
        </SectionContent>
      )}
      <ContactCheckCommentForm token={props.token} />
    </>
  ) : (
    <>
      <SectionTitle>Confirmez votre réponse</SectionTitle>
      <SectionContent>
        <p>
          Vous n'avez pas encore été contacté(e) au sujet de votre demande&nbsp;? Confirmez-le pour que nous relancions votre interlocuteur.
        </p>
        <Button disabled={isPending} onClick={() => submitAnswer({ contacted: false, token: props.token })}>
          Confirmer&nbsp;: je n'ai pas été contacté(e)
        </Button>
      </SectionContent>
    </>
  );
}

type ContactCheckCommentFormProps = {
  token: string;
};

/**
 * Optional free comment left once the answer is recorded, replaced by a confirmation once sent.
 */
function ContactCheckCommentForm({ token }: ContactCheckCommentFormProps) {
  const [isSent, setIsSent] = useState(false);
  const { mutateAsync: addComment } = trpc.demandContactCheck.addComment.useMutation();

  const form = useAppForm({
    ...schemaValidation(zAddContactCheckCommentInput),
    defaultValues: { comment: '', token },
    onSubmit: async ({ value }) => {
      await addComment(value);
      setIsSent(true);
    },
  });

  return isSent ? (
    <Alert severity="success" small description="Votre commentaire a bien été envoyé." />
  ) : (
    <Form form={form} className="flex flex-col gap-4">
      <form.AppField name="comment">{(field) => <field.TextareaField label="Vous souhaitez nous en dire plus&nbsp;?" />}</form.AppField>
      <form.SubmitButton>Envoyer mon commentaire</form.SubmitButton>
    </Form>
  );
}
