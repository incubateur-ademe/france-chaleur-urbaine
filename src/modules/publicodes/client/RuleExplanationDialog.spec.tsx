import type { RuleName } from '@incubateur-ademe/france-chaleur-urbaine-publicodes';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Engine from 'publicodes';
import { describe, expect, it, vi } from 'vitest';

import { RuleExplanationDialog } from './RuleExplanationDialog';

const ROOT_RULE = 'gaz coll avec cond . bilan . total avec aides';
const MAINTENANCE_RULE = 'gaz coll avec cond . coûts . petit entretien P2';
const OTHER_MODE_RULE = 'réseau de chaleur . coûts . petit entretien P2';

const renderExplanation = () => {
  const engine = new Engine<RuleName>({
    bâtiment: {},
    'bâtiment . nombre de logements': 5,
    'gaz coll avec cond': {},
    'gaz coll avec cond . bilan': {},
    [ROOT_RULE]: {
      somme: ['coûts . petit entretien P2', 'coûts . petit entretien P2 par logement tertiaire', OTHER_MODE_RULE],
    },
    'gaz coll avec cond . coûts': {},
    [MAINTENANCE_RULE]: 20,
    'gaz coll avec cond . coûts . petit entretien P2 par logement tertiaire': 'petit entretien P2 / bâtiment . nombre de logements',
    'réseau de chaleur': {},
    'réseau de chaleur . coûts': {},
    [OTHER_MODE_RULE]: 30,
  });
  render(<RuleExplanationDialog engine={engine} dottedName={ROOT_RULE} open onOpenChange={vi.fn()} />);
};

const ruleButtons = (rule: string) =>
  screen.getAllByRole('button').filter((button) => button.title === rule || button.title.startsWith(`${rule} (`));
const highlightedButtons = () => screen.getAllByRole('button').filter((button) => button.dataset.highlighted === 'true');

describe('RuleExplanationDialog', () => {
  it('opens the flat calculation view and still lets the user switch to the tree', async () => {
    const user = userEvent.setup();
    renderExplanation();

    expect(screen.getByRole('radio', { name: 'À plat' })).toBeChecked();
    expect(screen.getByText('Entrées du calcul (3) : saisies, valeurs par défaut et constantes réellement utilisées')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Arbre' }));

    expect(screen.getByRole('radio', { name: 'Arbre' })).toBeChecked();
    expect(screen.queryByText(/Entrées du calcul/)).not.toBeInTheDocument();
  });

  it('highlights relative and qualified occurrences together without matching the same label in another mode', async () => {
    const user = userEvent.setup();
    renderExplanation();
    const occurrences = ruleButtons(MAINTENANCE_RULE);
    expect(occurrences.map((button) => button.textContent)).toStrictEqual([
      'coûts . petit entretien P220',
      'petit entretien P220',
      'coûts . petit entretien P2',
    ]);

    await user.hover(occurrences[0]);

    expect(highlightedButtons()).toStrictEqual(occurrences);
    expect(ruleButtons(OTHER_MODE_RULE).map((button) => button.dataset.highlighted)).toStrictEqual(['false', 'false']);

    await user.hover(screen.getByText('Comment cette valeur est calculée'));

    expect(highlightedButtons()).toStrictEqual([]);

    fireEvent.focus(occurrences[2]);

    expect(highlightedButtons()).toStrictEqual(occurrences);

    fireEvent.blur(occurrences[2]);

    expect(highlightedButtons()).toStrictEqual([]);
  });
});
