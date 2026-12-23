import { useStore } from '@tanstack/react-form';
import type { z } from 'zod';

import { withFieldGroup } from '@/modules/form/useAppForm';

import { awarenessSources, type awarenessSurveyShape } from '../awareness-survey';

type AwarenessSurveyValues = z.input<z.ZodObject<typeof awarenessSurveyShape>>;

export const awarenessSurveyFields = {
  awarenessDetail: 'awarenessDetail',
  awarenessSource: 'awarenessSource',
} as const;

/**
 * Optional awareness question shared by both public demand forms.
 */
export const AwarenessSurveyFields = withFieldGroup<AwarenessSurveyValues, unknown>({
  defaultValues: { awarenessDetail: '', awarenessSource: '' } satisfies AwarenessSurveyValues,
  render: function AwarenessSurveyFieldsRender({ group }) {
    const source = useStore(group.store, (state) => state.values.awarenessSource);
    return (
      <div className="mb-6 flex flex-col gap-6">
        <group.AppField name="awarenessSource">
          {(field) => (
            <field.SelectField
              className="mb-0"
              label="Comment avez-vous connu France Chaleur Urbaine&nbsp;?"
              options={[
                { label: 'Je préfère ne pas répondre', value: '' },
                ...awarenessSources.map((source) => ({ label: source, value: source })),
              ]}
            />
          )}
        </group.AppField>
        {source === 'Autre' && (
          <group.AppField name="awarenessDetail">
            {(field) => <field.TextField className="mb-0" label="Précisez" nativeInputProps={{ maxLength: 500 }} />}
          </group.AppField>
        )}
      </div>
    );
  },
});
