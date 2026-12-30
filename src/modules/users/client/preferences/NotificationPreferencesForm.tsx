import { z } from 'zod';

import Loader from '@/components/ui/Loader';
import Notice from '@/components/ui/Notice';
import { trackPostHogEvent } from '@/modules/analytics/client';
import { Form } from '@/modules/form/Form';
import { schemaValidation, useAppForm } from '@/modules/form/useAppForm';
import { notify } from '@/modules/notification';
import trpc from '@/modules/trpc/client';
import { defaultUserPreferences, zNotificationPreferences } from '@/modules/users/constants';

import { NotificationPreferencesFields } from './NotificationPreferencesFields';

const zNotificationPreferencesForm = z.object({
  notifications: zNotificationPreferences,
});

function NotificationPreferencesForm() {
  const { data: profile, isLoading } = trpc.users.getProfile.useQuery();
  const utils = trpc.useUtils();

  const updatePreferences = trpc.users.updatePreferences.useMutation({
    onSuccess: () => {
      notify('success', 'Préférences enregistrées');
      void utils.users.getProfile.invalidate();
      void utils.users.getPreferences.invalidate();
    },
  });

  const form = useAppForm({
    ...schemaValidation(zNotificationPreferencesForm),
    defaultValues: {
      notifications: profile?.preferences.notifications ?? defaultUserPreferences.notifications,
    },
    onSubmit: async ({ value }) => {
      await updatePreferences.mutateAsync(value);
      for (const field of ['new_demands', 'pending_demands_reminder', 'status_changes'] as const) {
        if (value.notifications[field] !== profile?.preferences.notifications[field]) {
          trackPostHogEvent('account:preference_updated', { preference: `notifications.${field}`, value: value.notifications[field] });
        }
      }
    },
  });

  if (isLoading || !profile) {
    return <Loader variant="section" />;
  }

  if (!profile.notification_scope) {
    return (
      <Notice size="sm" variant="info">
        Les notifications et les rappels s’activent lorsque vous obtenez le droit de répondre sur un réseau de chaleur ou le droit
        d’accompagner les usagers sur un territoire.
      </Notice>
    );
  }

  const network = profile.notification_scope === 'network';
  return (
    <Form form={form} className="sm:min-h-126">
      <h2 className="text-xl! font-medium! mb-2!">Notifications par email</h2>
      <p className="text-sm! mb-4!">
        {network
          ? 'Les notifications concernent les demandes de raccordement affectées à vos réseaux. Elles s’activent dès qu’une permission sur un réseau est attribuée à votre compte.'
          : profile.notification_scope === 'both'
            ? 'Les notifications concernent les demandes affectées à vos réseaux et à vos territoires.'
            : 'Les notifications concernent les demandes affectées à vos territoires d’accompagnement.'}
      </p>
      <NotificationPreferencesFields form={form} fields="notifications" scope={profile.notification_scope} />
      <div className="flex justify-end mt-6">
        <form.SubmitButton>Enregistrer les préférences</form.SubmitButton>
      </div>
    </Form>
  );
}

export default NotificationPreferencesForm;
