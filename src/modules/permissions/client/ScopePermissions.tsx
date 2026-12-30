import { SegmentedButtons } from '@/components/ui/SegmentedButtons';

import { accessLabels, accessLevels, isNetwork, type ReviewedScope } from '../access';
import { permissionBoundsKey } from '../types';
import { PermissionHelp } from './PermissionHelp';

const keyOf = (s: Pick<ReviewedScope, 'type' | 'resource_id'>) => permissionBoundsKey(s.type, s.resource_id);
export function ScopePermissions({
  scopes,
  isRegistration,
  onChange,
  onBack,
}: {
  scopes: ReviewedScope[];
  isRegistration: boolean;
  onChange: (scopes: ReviewedScope[]) => void;
  onBack: (scopes: ReviewedScope[]) => void;
}) {
  return (
    <>
      <PermissionHelp compact={isRegistration} />
      {[false, true].map((network) => {
        const group = scopes.filter((s) => isNetwork(s.type) === network);
        if (!group.length) {
          return null;
        }
        return (
          <section key={String(network)} className="w-full border border-(--background-alt-grey-active)">
            <div className="flex flex-wrap items-center gap-2.5 bg-(--background-contrast-blue-france) px-4 py-2">
              <h3 className="m-0 text-lg font-medium">{network ? 'Réseaux de chaleur' : 'Territoires'}</h3>
              <span className="text-xs">
                {group.length} {network ? (group.length === 1 ? 'réseau' : 'réseaux') : group.length === 1 ? 'territoire' : 'territoires'}
              </span>
              <button
                type="button"
                className="ml-auto text-xs text-(--text-action-high-blue-france) underline"
                onClick={(event) =>
                  isRegistration
                    ? onBack(scopes)
                    : event.currentTarget.form?.querySelector<HTMLInputElement>('input[name="search"]')?.focus()
                }
              >
                Modifier le périmètre
              </button>
            </div>
            <div className="px-4 divide-y divide-(--background-alt-grey-active)">
              {isRegistration && (
                <div className="flex flex-wrap gap-2 py-4">
                  {group.map((s) => (
                    <button
                      type="button"
                      className="fr-tag fr-tag--dismiss bg-(--background-alt-grey) text-(--text-default-grey)"
                      key={keyOf(s)}
                      aria-label={`Retirer ${s.label}`}
                      onClick={() => {
                        if (scopes.length === 1) {
                          onBack([]);
                        } else {
                          onChange(scopes.filter((item) => item !== s));
                        }
                      }}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              {(['rcu_access', 'renewable_access'] as const).map((field) => {
                if (network && field === 'renewable_access') {
                  return null;
                }
                const label =
                  field === 'rcu_access'
                    ? 'Raccordement aux réseaux de chaleur'
                    : isRegistration
                      ? 'Accompagnement chaleur renouvelable (autres EnR)'
                      : 'Accompagnement chaleur renouvelable';
                return (
                  <div key={field} className="py-4">
                    <div className="font-medium mb-4">{label}</div>
                    <SegmentedButtons
                      label={label}
                      options={accessLevels}
                      labels={accessLabels}
                      value={group[0][field]}
                      onChange={(level) =>
                        onChange(scopes.map((scope) => (isNetwork(scope.type) === network ? { ...scope, [field]: level } : scope)))
                      }
                    />
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}
