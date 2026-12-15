import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { Command } from '@commander-js/extra-typings';
import Papa from 'papaparse';

import { runTilesGeneration } from '@/modules/tiles/server/generation-run';
import { kdb } from '@/server/db/kysely';

type EcoreseauCsvRow = {
  collectivite: string;
  reseau: string;
  identifiant: string;
};

async function loadEcoreseauIds(filepath: string): Promise<string[]> {
  const fileContent = await readFile(filepath, 'utf8');
  const parsed = Papa.parse<EcoreseauCsvRow>(fileContent, {
    header: true,
    skipEmptyLines: true,
  });

  if (parsed.errors.length > 0) {
    throw new Error(`Erreur de parsing dans ${filepath}: ${parsed.errors[0]?.message ?? 'erreur inconnue'}`);
  }

  const identifiers = parsed.data.map((row) => row.identifiant?.trim());
  if (identifiers.length === 0 || identifiers.some((identifier) => !identifier || !/^\d{4}C$/.test(identifier))) {
    throw new Error(`Liste de lauréats vide ou identifiant SNCU invalide dans ${filepath}`);
  }
  if (new Set(identifiers).size !== identifiers.length) {
    throw new Error(`Identifiants SNCU en doublon dans ${filepath}`);
  }
  return identifiers;
}

export function registerEcoreseauCommand(parentProgram: Command) {
  parentProgram
    .command('import:ecoreseau')
    .description('Importe les labels Ecoréseau depuis les CSV et met à jour reseaux_de_chaleur.ecoreseau via l’ID SNCU')
    .option('--dry-run', 'Affiche le bilan sans modifier les labels ni régénérer les tuiles', false)
    .action(async (options) => {
      const [ecoreseauIds, ecoreseauPlusIds] = await Promise.all([
        loadEcoreseauIds(resolve(process.cwd(), 'src/data/ecoreseau/Laureats_Label_Ecoreseau_2026.csv')),
        loadEcoreseauIds(resolve(process.cwd(), 'src/data/ecoreseau/Laureats_Label_Ecoreseau_+_2026.csv')),
      ]);
      if (ecoreseauIds.some((identifier) => ecoreseauPlusIds.includes(identifier))) {
        throw new Error('Un réseau ne peut pas figurer dans les deux listes de lauréats');
      }
      const laureateIds = [...ecoreseauIds, ...ecoreseauPlusIds];

      await kdb.transaction().execute(async (tx) => {
        const networks = await tx
          .selectFrom('reseaux_de_chaleur')
          .select(['Identifiant reseau', 'ecoreseau'])
          .where((expression) =>
            expression.or([expression('ecoreseau', 'is not', null), expression('Identifiant reseau', 'in', laureateIds)])
          )
          .execute();
        const matchedIds = new Set(networks.map((network) => network['Identifiant reseau']));
        console.info({
          dryRun: options.dryRun,
          ecoreseau: ecoreseauIds.filter((identifier) => matchedIds.has(identifier)).length,
          ecoreseauPlus: ecoreseauPlusIds.filter((identifier) => matchedIds.has(identifier)).length,
          missingIds: laureateIds.filter((identifier) => !matchedIds.has(identifier)),
          removed: networks.filter((network) => network.ecoreseau && !laureateIds.includes(network['Identifiant reseau'] ?? '')).length,
        });

        if (options.dryRun) {
          return;
        }

        await tx.updateTable('reseaux_de_chaleur').set({ ecoreseau: null }).where('ecoreseau', 'is not', null).execute();
        await tx
          .updateTable('reseaux_de_chaleur')
          .set({ ecoreseau: 'ecoreseau 2026' })
          .where('Identifiant reseau', 'in', ecoreseauIds)
          .execute();
        await tx
          .updateTable('reseaux_de_chaleur')
          .set({ ecoreseau: 'ecoreseau + 2026' })
          .where('Identifiant reseau', 'in', ecoreseauPlusIds)
          .execute();
      });

      if (!options.dryRun) {
        await runTilesGeneration('reseaux-de-chaleur');
      }

      console.info(options.dryRun ? 'Simulation Ecoréseau terminée' : 'Import Ecoréseau terminé');
    });
}
