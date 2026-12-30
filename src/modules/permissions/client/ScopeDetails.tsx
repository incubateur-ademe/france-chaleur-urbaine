import { accessLabels, isNetwork, type ReviewedScope } from '../access';
import { permissionTypeLabels } from '../constants';
export const ScopeDetails = ({ scope }: { scope: ReviewedScope }) => (
  <div>
    <strong>{scope.label}</strong> <span className="fr-badge fr-badge--sm">{permissionTypeLabels[scope.type]}</span>
    <div className="text-sm">
      Raccordement · {accessLabels[scope.rcu_access]}
      {!isNetwork(scope.type) && <> / Chaleur renouvelable · {accessLabels[scope.renewable_access]}</>}
    </div>
  </div>
);
