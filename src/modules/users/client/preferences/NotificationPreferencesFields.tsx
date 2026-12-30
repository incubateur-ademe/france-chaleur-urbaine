import { ToggleSwitch } from '@codegouvfr/react-dsfr/ToggleSwitch';
import { useRef } from 'react';

import { SegmentedButtons } from '@/components/ui/SegmentedButtons';
import { businessRules } from '@/modules/app/business-rules';
import { withFieldGroup } from '@/modules/form/useAppForm';
import {
  type DeliveryFrequency,
  defaultUserPreferences,
  deliveryFrequencies,
  type NotificationPreferences,
  type NotificationScope,
  newDemandsNotificationFrequencyLabels,
} from '@/modules/users/constants';

type Props = { scope: NotificationScope; compact?: boolean };
type Choice = NotificationPreferences[keyof NotificationPreferences];
type Frequency = DeliveryFrequency | 'daily' | 'tuesday' | 'none';

function NotificationRow({
  label,
  hint,
  value,
  onChange,
  initial,
  compact,
}: {
  label: string;
  hint: string;
  value: Choice;
  onChange: (value: DeliveryFrequency | 'none') => void;
  initial: DeliveryFrequency;
  compact?: boolean;
}) {
  const previous = useRef(initial);
  const frequency: Frequency = value === true ? 'tuesday' : value || 'none';
  const active = frequency !== 'none';
  const legacy = frequency === 'daily' || frequency === 'tuesday';
  return (
    <div
      className={`flex flex-col gap-3 justify-between border-t border-(--border-default-grey) py-4 ${compact ? '' : 'lg:flex-row lg:items-center'}`}
    >
      <div>
        <ToggleSwitch
          labelPosition="left"
          className="sm:w-fit! sm:max-w-none!"
          label={label}
          checked={active}
          showCheckedHint={false}
          onChange={(on) => {
            if (active && !legacy) {
              previous.current = frequency;
            }
            onChange(on ? previous.current : 'none');
          }}
        />
        <p className="text-xs! text-(--text-mention-grey) mt-2! mb-0!">{hint}</p>
        {legacy && (
          <p className="text-sm! mt-1! mb-0!">
            Fréquence actuelle conservée · {frequency === 'daily' ? 'Chaque jour ouvré' : 'Chaque mardi'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3 items-center lg:shrink-0">
        <span>Fréquence d’envoi</span>
        <SegmentedButtons
          label={`Fréquence d’envoi · ${label}`}
          options={deliveryFrequencies}
          labels={newDemandsNotificationFrequencyLabels}
          value={frequency}
          disabled={!active}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

export const NotificationPreferencesFields = withFieldGroup<NotificationPreferences, unknown, Props>({
  defaultValues: defaultUserPreferences.notifications,
  render: function NotificationPreferencesFieldsRender({ group, scope, compact }) {
    const network = scope === 'network';
    const territory = scope === 'ccrt';
    return (
      <>
        <group.AppField name="new_demands">
          {(field) => (
            <NotificationRow
              compact={compact}
              initial="immediate"
              value={field.state.value}
              onChange={field.handleChange}
              label={
                network
                  ? 'Nouvelle demande de raccordement'
                  : territory
                    ? 'Nouvelle demande d’accompagnement'
                    : 'Nouvelle demande de raccordement ou d’accompagnement'
              }
              hint={
                network
                  ? 'Dès qu’une demande est affectée à l’un de vos réseaux.'
                  : territory
                    ? 'Dès qu’une demande est publiée sur votre territoire.'
                    : 'Dès qu’une demande est affectée à vos réseaux ou publiée sur vos territoires.'
              }
            />
          )}
        </group.AppField>
        <group.AppField name="pending_demands_reminder">
          {(field) => (
            <NotificationRow
              compact={compact}
              initial="weekly"
              value={field.state.value}
              onChange={field.handleChange}
              label="Demande encore en attente"
              hint={`Rappel lorsqu’une nouvelle demande n’a pas été traitée après ${businessRules.unhandledDemandReminderDays.display}.`}
            />
          )}
        </group.AppField>
        <group.AppField name="status_changes">
          {(field) => (
            <NotificationRow
              compact={compact}
              initial="immediate"
              value={field.state.value}
              onChange={field.handleChange}
              label="Statut des demandes"
              hint="Lorsqu’une autre personne modifie le statut de l’une de vos demandes."
            />
          )}
        </group.AppField>
      </>
    );
  },
});
