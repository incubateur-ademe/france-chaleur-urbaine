import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runTilesGeneration } from '@/modules/tiles/server/generation-run';
import { kdb } from '@/server/db/kysely';
import { parentLogger } from '@/server/helpers/logger';
import { cleanDatabase, seedReseauDeChaleur } from '@/tests/fixtures';

import { importEcoreseau } from './ecoreseau';

vi.mock('@/modules/tiles/server/generation-run', () => ({ runTilesGeneration: vi.fn() }));

const readLabels = () => kdb.selectFrom('reseaux_de_chaleur').select(['id_fcu', 'ecoreseau']).orderBy('id_fcu').execute();

const logger = parentLogger.child({ name: 'ecoreseau-test' });
const runImport = (dryRun = false) => importEcoreseau({ logger, options: { dryRun } });

describe('Écoréseau 2026 import', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await cleanDatabase();
    await Promise.all([
      seedReseauDeChaleur({ 'Identifiant reseau': '6204C', id_fcu: 1, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ 'Identifiant reseau': '6210C', id_fcu: 2, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ ecoreseau: 'ecoreseau + 2025', 'Identifiant reseau': '4501C', id_fcu: 3, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ ecoreseau: 'ecoreseau 2025', 'Identifiant reseau': '2501C', id_fcu: 4, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ ecoreseau: 'ecoreseau 2025', 'Identifiant reseau': '0108C', id_fcu: 5, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ ecoreseau: 'ecoreseau + 2025', 'Identifiant reseau': null, id_fcu: 6, ouvert_aux_raccordements: true }),
      seedReseauDeChaleur({ 'Identifiant reseau': '9999C', id_fcu: 7, ouvert_aux_raccordements: true }),
    ]);
  });

  it('replaces labels, switches categories, removes former laureates and remains idempotent', async () => {
    await runImport();
    const expected = [
      { ecoreseau: 'ecoreseau 2026', id_fcu: 1 },
      { ecoreseau: 'ecoreseau + 2026', id_fcu: 2 },
      { ecoreseau: 'ecoreseau 2026', id_fcu: 3 },
      { ecoreseau: 'ecoreseau + 2026', id_fcu: 4 },
      { ecoreseau: null, id_fcu: 5 },
      { ecoreseau: null, id_fcu: 6 },
      { ecoreseau: null, id_fcu: 7 },
    ];
    expect(await readLabels()).toStrictEqual(expected);
    expect(runTilesGeneration).toHaveBeenCalledExactlyOnceWith('reseaux-de-chaleur');

    await runImport();
    expect(await readLabels()).toStrictEqual(expected);
  });

  it('reports missing identifiers without changing labels or generating tiles in dry-run mode', async () => {
    const original = await readLabels();
    const output = vi.spyOn(logger, 'info').mockImplementation(() => logger);

    try {
      await runImport(true);

      expect(await readLabels()).toStrictEqual(original);
      expect(runTilesGeneration).not.toHaveBeenCalled();
      expect(output).toHaveBeenCalledWith('Bilan Écoréseau', {
        dryRun: true,
        ecoreseau: 2,
        ecoreseauPlus: 2,
        missingIds: expect.arrayContaining(['3325C', '3303C']),
        removed: 2,
      });
    } finally {
      output.mockRestore();
    }
  });
});
