import { z } from 'zod';

import Alert from '@/components/ui/Alert';
import Image from '@/components/ui/Image';
import Link from '@/components/ui/Link';
import { useAuthentication, useRedirectionAfterLogin } from '@/modules/auth/client/hooks';
import { DEMAND_TRACKING_PAGE_PATH } from '@/modules/demand-tracking/constants';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { toastErrors } from '@/modules/notification';

const zLoginForm = z.object({
  email: z.email('Veuillez entrer une adresse email valide'),
  password: z.string().min(1, 'Veuillez saisir votre mot de passe'),
});

export type LoginFormProps = {
  callbackUrl: string;
  /** The previous sign-in attempt failed: remind that demands no longer need an account. */
  hasLoginError?: boolean;
};

/**
 * Credentials login form (email + password), redirects after a successful sign-in.
 */
export function LoginForm({ callbackUrl, hasLoginError = false }: LoginFormProps) {
  const { signIn, session } = useAuthentication();
  useRedirectionAfterLogin(session);

  const form = useAppForm({
    ...schemaValidation(zLoginForm),
    defaultValues: { email: '', password: '' },
    onSubmit: toastErrors(async ({ value }) => {
      await signIn('credentials', {
        callbackUrl,
        email: value.email,
        password: value.password,
      });
    }),
  });

  return (
    <Form form={form}>
      {hasLoginError && (
        <Alert variant="info" size="sm" className="mb-4">
          Vous avez déposé une demande&nbsp;? Plus besoin de compte pour la suivre&nbsp;:{' '}
          <Link href={DEMAND_TRACKING_PAGE_PATH}>Suivre ma demande</Link>
        </Alert>
      )}
      <div className="grid gap-2.5 [&_.fr-input-group]:mb-0 [&_.fr-password]:mb-0">
        <form.AppField name="email">
          {(field) => (
            <field.EmailField
              label="Email"
              hintText="Format attendu&nbsp;: nom@domaine.fr"
              nativeInputProps={{ autoComplete: 'username' }}
            />
          )}
        </form.AppField>
        <form.AppField name="password">{(field) => <field.PasswordField label="Mot de passe" />}</form.AppField>
        <div className="flex items-center gap-1 text-xs text-(--text-default-info)">
          <Image src="/img/espace-pro/info.svg" alt="" width={16} height={16} />
          <Link href="/reset-password">Mot de passe oublié&nbsp;?</Link>
        </div>
        <form.SubmitButton size="large" full>
          Se connecter
        </form.SubmitButton>
        <div className="text-center text-lg">ou</div>
        <div className="grid sm:grid-cols-2 items-center gap-2.5 text-center text-lg">
          <span>Pas encore de compte&nbsp;?</span>
          <Link variant="secondary" className="fr-btn--lg justify-center" href="/inscription">
            Créer un compte
          </Link>
        </div>
      </div>
    </Form>
  );
}
