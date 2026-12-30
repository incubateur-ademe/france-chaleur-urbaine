import { z } from 'zod';

import { LoginForm, type LoginFormProps } from '@/components/connexion/LoginForm';
import { ProfessionalAccountNotice } from '@/components/connexion/ProfessionalAccountNotice';
import SimplePage from '@/components/shared/page/SimplePage';
import { activateUser } from '@/modules/auth/server/service';
import { getPendingMfaUserId, withServerSession } from '@/server/authentication';
import { logger } from '@/server/helpers/logger';
import { stripDomainFromURL } from '@/utils/url';

function ConnectionPage(props: LoginFormProps): JSX.Element {
  return (
    <SimplePage
      title="Connexion"
      description="Connectez-vous à votre compte France Chaleur Urbaine."
      className="bg-(--background-alt-grey) px-4 py-9 min-h-[75vh]"
    >
      <div className="mx-auto grid max-w-260 gap-6 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
        <section className="border border-(--border-default-grey) bg-(--background-default-grey) p-4 sm:p-6">
          <h1 className="mb-2 text-(--text-title-blue-france)">Connexion</h1>
          <p className="mb-3 text-lg">Accédez à votre espace professionnel.</p>
          <LoginForm {...props} />
        </section>
        <ProfessionalAccountNotice />
      </div>
    </SimplePage>
  );
}

export const getServerSideProps = withServerSession(async ({ context, session }) => {
  // in case of next-auth error, we reuse the notify query param
  if (context.query.error) {
    return {
      redirect: {
        destination: `/connexion?notify=error:${encodeURIComponent(context.query.error as string)}`,
        permanent: false,
      },
    };
  }

  // activation token after registration
  if (context.query.activationToken) {
    try {
      const activationToken = await z.string().max(100).parseAsync(context.query.activationToken);
      await activateUser(activationToken);
      return {
        redirect: {
          destination: `/connexion?notify=success:${encodeURIComponent(
            'Votre email a été confirmé. Vous pouvez maintenant vous connecter à France Chaleur Urbaine.'
          )}`,
          permanent: false,
        },
      };
    } catch (err: any) {
      logger.error('activation error', { err });
      return {
        redirect: {
          destination: `/connexion?notify=error:${encodeURIComponent("Le jeton de confirmation n'est pas valide")}`,
          permanent: false,
        },
      };
    }
  }

  if (session) {
    return {
      redirect: {
        destination: '/pro/tableau-de-bord',
        permanent: false,
      },
    };
  }

  const callbackUrl = stripDomainFromURL(context.query.callbackUrl as string) || '/pro/tableau-de-bord';
  if (await getPendingMfaUserId(context)) {
    return {
      redirect: {
        destination: `/connexion/verification?callbackUrl=${encodeURIComponent(callbackUrl)}`,
        permanent: false,
      },
    };
  }

  return {
    props: {
      callbackUrl,
      // a failed sign-in lands here with ?notify=error:… (see the redirect above)
      hasLoginError: typeof context.query.notify === 'string' && context.query.notify.startsWith('error:'),
    },
  };
});

export default ConnectionPage;
