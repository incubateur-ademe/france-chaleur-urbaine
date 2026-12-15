import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import type { RuleName } from '@betagouv/france-chaleur-urbaine-publicodes';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Engine from 'publicodes';
import { describe, expect, it, vi } from 'vitest';

import { ScenariosTable } from './ScenariosTable';
import { createScenarioEngine, type Scenario } from './scenario-model';

// The package entrypoint uses import assertions, unsupported by Node 24.
const rules = JSON.parse(
  readFileSync(
    createRequire(import.meta.url).resolve(
      '@betagouv/france-chaleur-urbaine-publicodes/publicodes-build/france-chaleur-urbaine-publicodes.model.json'
    ),
    'utf8'
  )
);

const scenarios: Scenario[] = [
  {
    id: 'reference',
    label: 'Référence',
    mode: 'gaz coll avec cond',
    overrides: {
      'gaz coll avec cond . installation . production eau chaude sanitaire': 'oui',
      'gaz coll avec cond . installation . puissance chauffage': 42,
    },
  },
  {
    id: 'variant',
    label: 'Variante',
    mode: 'gaz coll avec cond',
    overrides: {
      'gaz coll avec cond . installation . production eau chaude sanitaire': 'non',
      'gaz coll avec cond . installation . puissance chauffage': 84,
    },
  },
];

describe('ScenariosTable installation sizing', () => {
  it('shows scenario-specific powers before annual costs, handles booleans and missing rules, and explains each value', async () => {
    const user = userEvent.setup();
    const baseEngine = new Engine<RuleName>(rules, { logger: { error: vi.fn(), log: vi.fn(), warn: vi.fn() } });
    const engines = Object.fromEntries(scenarios.map((scenario) => [scenario.id, createScenarioEngine(baseEngine, {}, scenario)]));
    const onExplain = vi.fn();
    render(
      <ScenariosTable
        scenarios={scenarios}
        engines={engines}
        isTertiaire={false}
        onEdit={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
        onRename={vi.fn()}
        onChangeMode={vi.fn()}
        onExplain={onExplain}
      />
    );
    const rows = screen.getAllByRole('row');
    const powerHeading = screen.getByRole('row', { name: 'Puissance totale des installations' });
    const costHeading = screen.getByRole('row', { name: 'Coût annuel par logement' });
    expect(rows.indexOf(powerHeading)).toBeLessThan(rows.indexOf(costHeading));
    const heatingPowerRow = screen.getByRole('row', { name: 'Puissance nécessaire équipement chauffage kW 42 84' });
    expect(
      within(heatingPowerRow)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toStrictEqual(['42', '84']);
    const ecsRow = screen.getByRole('row', { name: 'Production eau chaude sanitaire oui non' });
    expect(
      within(ecsRow)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toStrictEqual(['oui', 'non']);
    const coolingPowerRow = screen.getByRole('row', { name: 'Puissance nécessaire pour refroidissement équipement kW — —' });
    expect(within(coolingPowerRow).queryAllByRole('button')).toStrictEqual([]);

    await user.click(within(heatingPowerRow).getByRole('button', { name: '84' }));

    expect(onExplain).toHaveBeenCalledWith(engines.variant, 'gaz coll avec cond . installation . puissance chauffage');
  });
});
