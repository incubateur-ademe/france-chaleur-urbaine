import { environmentsFile, readDatabaseEnvironment } from '@cli/environments';
import type { Command } from '@commander-js/extra-typings';
import prompts from 'prompts';
import { z } from 'zod';

import { serverConfig } from '@/server/config';
import { anonymizeDatabase } from '@/server/db/anonymize';
import { runBash } from '@/utils/system';

import { type BootstrapBundle, bootstrapBundleNames, selectBootstrapTables } from './commands/db-bootstrap';
import { copyTables } from './commands/db-copy';

/**
 * Database operations run from a developer machine. The command names are not prefixed with the module name: they
 * predate the module and are called by scripts and runbooks (`pnpm db:bootstrap`, infra/refresh-template.sh).
 */
export function registerDatabaseCommands(program: Command) {
  program
    .command('db:bootstrap')
    .description('Initialise la base de données avec les tables depuis la production, par bundles ou table par table')
    .option('--sequential', 'Télécharge les tables une par une', false)
    .option('--from <environment>', `Environnement source, défini dans ${environmentsFile}`, 'prod')
    .option(
      '--bundle <bundles...>',
      `Bundles à télécharger sans prompt (${bootstrapBundleNames.join(', ')})`,
      (value: string, previous: BootstrapBundle[] = []) => [...previous, z.enum(bootstrapBundleNames).parse(value)]
    )
    .action(async ({ sequential, from, bundle }) => {
      const selectedTables = await selectBootstrapTables(bundle ?? []);

      if (selectedTables.length === 0) {
        console.warn('Aucune table sélectionnée. Opération annulée.');
        return;
      }

      const [source, target] = await Promise.all([readDatabaseEnvironment(from), readDatabaseEnvironment('local')]);
      if (sequential) {
        for (const table of selectedTables) {
          await copyTables({ noConstraints: false, source, tables: [table], target });
        }
      } else {
        await copyTables({ noConstraints: false, source, tables: selectedTables, target });
      }
      if (selectedTables.includes('users')) {
        console.info('Données personnelles importées : lancer `pnpm cli db:anonymize` pour pseudonymiser la base locale.');
      }
    });

  program
    .command('db:copy')
    .description(
      `Remplace le contenu de tables d'un environnement par celui d'un autre (données seules, en une transaction). Les environnements sont définis dans ${environmentsFile}. Toute cible autre que local demande de retaper son nom.`
    )
    .argument('<source>', 'Environnement source')
    .argument('<target>', 'Environnement cible')
    .argument('<tables...>', 'Tables à copier')
    .option('--no-constraints', "Désactive les clés étrangères de la cible pendant l'import (rôle superutilisateur requis)")
    .action(async (sourceName, targetName, tables, options) => {
      const [source, target] = await Promise.all([readDatabaseEnvironment(sourceName), readDatabaseEnvironment(targetName)]);
      await copyTables({ noConstraints: !options.constraints, source, tables, target });
    });

  program
    .command('db:anonymize')
    .description(
      'Pseudonymise les données personnelles de la base (à lancer après db:bootstrap). Refuse toute base déployée : seules une base locale et la base de préparation du modèle (fcu_template_next) sont acceptées.'
    )
    .option('--yes', 'Ne demande pas de confirmation', false)
    .action(async ({ yes }) => {
      if (!yes) {
        const { confirmed } = (await prompts({
          initial: false,
          message: 'Remplacer les identités, contacts, commentaires, emails, IP et jetons de la base ? (irréversible)',
          name: 'confirmed',
          type: 'confirm',
        })) as { confirmed: boolean };
        if (!confirmed) {
          console.warn('Opération annulée.');
          return;
        }
      }
      const report = await anonymizeDatabase(serverConfig.DATABASE_URL);
      console.table(report);
      console.info(
        'Comptes non admin anonymisés en <role>-<id>@fcu.local, sans mot de passe. Les admins et les comptes @fcu.local sont conservés.'
      );
    });

  program
    .command('db:sync')
    .option('--single <table>', 'Print the table schema to stdout', '')
    .description('Génère les modèles TypeScript depuis la BDD')
    .action(async ({ single }) => {
      const patternOptions = single
        ? `--print --include-pattern="public.${single}"`
        : '--out-file ./src/server/db/kysely/database.ts --exclude-pattern="(public.spatial_ref_sys|topology.*|tiger.*|public.geography_columns|public.geometry_columns)"';
      await runBash(`pnpm kysely-codegen --numeric-parser number --env-file="./.env.local" --log-level=error ${patternOptions}`);
      if (!single) {
        await runBash('pnpm lint:fix:file ./src/server/db/kysely/database.ts');
      }
    });
}
