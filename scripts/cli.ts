import '@/load-env';

import { writeFile } from 'node:fs/promises';

import { refreshStatistics } from '@cli/stats/refresh';
import { createCommand } from '@commander-js/extra-typings';
import { genSalt, hash } from 'bcryptjs';
import prompts from 'prompts';
import { z } from 'zod';

import { registerAdemeConnectCommands } from '@/modules/ademe-connect/commands';
import { registerAppCommands } from '@/modules/app/commands';
import { registerBdnbCommands } from '@/modules/bdnb/commands';
import { refreshCustomTerritories } from '@/modules/custom-territories/server/service';
import { registerDataCommands } from '@/modules/data/commands';
import { registerDatabaseCommands } from '@/modules/database/commands';
import { registerJobsCommands } from '@/modules/jobs/commands';
import { registerOptimizationCommands } from '@/modules/optimization/commands';
import { renderOpenApiYaml } from '@/modules/partner-api/server/openapi';
import { registerProEligibilityTestsCommands } from '@/modules/pro-eligibility-tests/commands';
import { registerNetworkCommands } from '@/modules/reseaux/commands';
import { registerTilesCommands } from '@/modules/tiles/commands';
import { serverConfig } from '@/server/config';
import { aggregateMonthlyStats } from '@/server/cron/aggregateMonthlyStats';
import { isTemplateStagingDatabase } from '@/server/db/anonymize';
import { kdb, sql } from '@/server/db/kysely';
import { logger } from '@/server/helpers/logger';
import { registerTestCommands } from '@/tests/commands';
import { userRoles } from '@/types/enum/UserRole';
import { fetchJSON } from '@/utils/network';
import { runBash, runCommand } from '@/utils/system';
import { sleep } from '@/utils/time';

import { registerOpendataCommands } from '../src/modules/opendata/commands';
import { upsertFixedSimulateurData } from './simulateur/import';

const program = createCommand();

async function warnOnProdDatabase(): Promise<void> {
  if (process.env.DATABASE_URL?.includes('postgres_fcu@localhost') || isTemplateStagingDatabase(serverConfig.DATABASE_URL)) {
    return;
  }
  const response = await prompts({
    initial: true,
    message: 'Vous allez lancer la commande sur une base non locale, êtes-vous sûr de vouloir continuer ?',
    name: 'agree',
    type: 'confirm',
  });

  if (!response.agree) {
    process.exit(2);
  }

  await sleep(2000); // Wait 2 seconds in case operator changes his mind
}

/** The only commands meant to run in a deployed container. The others are developer tools, run from a developer machine. */
const DEPLOYED_COMMANDS = ['jobs', 'db:anonymize'];

type CommandNode = { name: () => string; parent: CommandNode | null };

const topLevelCommandName = (command: CommandNode): string =>
  command.parent?.parent ? topLevelCommandName(command.parent) : command.name();

program
  .name('FCU CLI')
  .version('0.1.0')
  .hook('preAction', (_rootCommand, actionCommand) => {
    // APP is only defined in a deployed environment (set in Coolify, see infra/README.md)
    const commandName = topLevelCommandName(actionCommand);
    if (serverConfig.APP && !DEPLOYED_COMMANDS.includes(commandName)) {
      throw new Error(
        `« ${commandName} » est un outil de développement : il ne se lance pas dans un environnement déployé (${serverConfig.APP}). Commandes disponibles ici : ${DEPLOYED_COMMANDS.join(', ')}.`
      );
    }
  })
  .hook('postAction', async () => {
    await kdb.destroy();
  });

registerAdemeConnectCommands(program);
registerAppCommands(program);
registerBdnbCommands(program);
registerDataCommands(program);
registerDatabaseCommands(program);
registerJobsCommands(program);
registerOptimizationCommands(program);
registerProEligibilityTestsCommands(program);
registerNetworkCommands(program);
registerOpendataCommands(program);
registerTilesCommands(program);
registerTestCommands(program);

program
  .command('openapi:generate')
  .description('Génère public/openapi-schema.yaml depuis le schéma zod du partner-api')
  .action(async () => {
    await writeFile('public/openapi-schema.yaml', renderOpenApiYaml());
    logger.info('OpenAPI spec written to public/openapi-schema.yaml');
  });

type EPCI = {
  code: string;
  nom: string;
  type: string;
  modeFinancement: string;
  populationTotale: number;
  populationMunicipale: number;
  membres: {
    code: string;
    siren: string;
    nom: string;
    populationTotale: number;
    populationMunicipale: number;
  }[];
};

program
  .command('import:epci')
  .description('Import the french EPCI')
  .action(async () => {
    const allEPCI = await fetchJSON<EPCI[]>('https://unpkg.com/@etalab/decoupage-administratif@5.2.0/data/epci.json');
    const epci = allEPCI.map((metropole) => ({
      code: metropole.code,
      membres: JSON.stringify(metropole.membres.map((membre) => ({ code: membre.code, nom: membre.nom }))),
      nom: metropole.nom,
      type: metropole.type,
    }));

    await kdb.transaction().execute(async (tx) => {
      await tx.deleteFrom('epci').execute();
      await tx.insertInto('epci').values(epci).execute();
    });
    console.info(`${epci.length} EPCI importés`);
  });

type EPT = {
  code: string;
  nom: string;
  type: string;
  modeFinancement: string;
  populationTotale: number;
  populationMunicipale: number;
  membres: {
    code: string;
    siren: string;
    nom: string;
    populationTotale: number;
    populationMunicipale: number;
  }[];
};

program
  .command('custom-territories:refresh')
  .description(
    'Re-resolve every custom territory recipe, then custom_territory_ids on every demand (run after every IGN communes or EPT update)'
  )
  .action(async () => {
    const result = await refreshCustomTerritories();
    console.info(
      `${result.custom_territories} territoire(s) personnalisé(s), ${result.demands} demande(s) de raccordement et ${result.demands_chaleur_renouvelable} demande(s) chaleur renouvelable mis à jour`
    );
  });

program
  .command('import:ept')
  .description('Import the french EPT (Établissements Publics Territoriaux) (used for dynamic rules)')
  .action(async () => {
    const allEPT = await fetchJSON<EPT[]>('https://unpkg.com/@etalab/decoupage-administratif@5.2.0/data/ept.json');
    const ept = allEPT.map((etablissement) => ({
      code: etablissement.code,
      membres: JSON.stringify(etablissement.membres.map((membre) => ({ code: membre.code, nom: membre.nom }))),
      nom: etablissement.nom,
      type: etablissement.type,
    }));

    await kdb.transaction().execute(async (tx) => {
      await tx.deleteFrom('ept').execute();
      await tx.insertInto('ept').values(ept).execute();
    });
    console.info(`${ept.length} EPT importés`);
  });

program
  .command('import:batenr')
  .description(
    "Cette commande permet d'importer les données de BatEnr depuis la plateforme data.gouv.fr afin de connaitre les zone GMI et les PPA"
  )
  .action(async () => {
    await runCommand('scripts/batenr/import-batenr-data.sh');
  });

program
  .command('communes:search')
  .description('Recherche une commune dans la table ign_communes')
  .argument('<commune>', 'nom de la commune')
  .action(async (commune) => {
    const res = await kdb
      .selectFrom('ign_communes')
      .select(['insee_com', 'nom'])
      .where((eb) => eb(eb.fn('immutable_unaccent', ['nom']), 'ilike', sql`immutable_unaccent('%' || ${commune} || '%')`))
      .orderBy('insee_com')
      .execute();
    if (res.length === 0) {
      logger.info(`Aucun résultat`);
      return;
    }
    logger.info(`${res.length} résultats:`);
    logger.info('Code INSEE | Nom');
    logger.info('-----------|------------------');
    res.forEach((r) => {
      logger.info(`${r.insee_com?.padEnd(10)} | ${r.nom}`);
    });
  });

program
  .command('update-simulateur')
  .description('Take AMORCE file and either create records in database or update them.')
  .argument('<filepath>', 'Path to the Amorce file')
  .action(async (filepath) => {
    await upsertFixedSimulateurData(filepath);
  });

program
  .command('stats:update-monthly')
  .description('Update the table matomo_stats used by the stats page. Data come from Matomo and the database.')
  .argument('[start-date]', 'Format : YYYY-MM-DD')
  .argument('[end-date]', 'Format : YYYY-MM-DD')
  .action(async (startDate, endDate) => {
    if (!process.env.DRY_RUN) {
      logger.info('');
      logger.info('USAGE:');
      logger.info('⚠️ DRY_RUN is not set, use DRY_RUN=<true|false> pnpm cli stats:update-monthly ...');
      process.exit(1);
    }

    await aggregateMonthlyStats(startDate, endDate);
  });

program
  .command('stats:refresh')
  .description('Refresh the statistics')
  .action(async () => {
    await refreshStatistics();
  });

program
  .command('users:add')
  .description('Add a new user')
  .argument('<email>', 'Email of the user', (v) => z.email().trim().toLowerCase().parse(v))
  .argument('<password>', 'Password of the user')
  .argument('<role>', 'Role of the user', (v) => z.enum(userRoles).parse(v))
  .action(async (email, password, role) => {
    const existingUser = await kdb.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst();
    if (existingUser) {
      throw new Error(`L'utilisateur associé à l'email '${email}' existe déjà.`);
    }

    await kdb
      .insertInto('users')
      .values({
        email,
        password: await hash(password, await genSalt(10)),
        role,
        status: 'valid',
      })
      .execute();
    logger.info(`Utilisateur ${email} créé avec succès.`);
  });

program
  .command('gitbook:import')
  .description('Etapes à suivre pour mettre à jour les actualités depuis GitBook')
  .action(async () => {
    console.info(`
      git fetch
      git checkout dev
      git pull --rebase
      git merge origin/feat/content

      Etapes à réaliser :
      1. Vérifier et résoudre les conflits
        - Pour plus de facilité si vous utilisez un GUI git -> "git add . && git reset HEAD"

      2. Ouvrir le fichier src/data/contents/index.ts, puis entrer le prompt suivant :
        - Applique @import-gitbook.mdc <contenu du ticket Trello>

      Cela devrait :
        - Ajouter une section pour l'article
        - Référencer le contenu de l'article en l'important
        - Compléter :
          - l'image de couverture (visible dans le frontmatter de l'article)
          - titre (titre h1 du contenu),
          - slug (nom du fichier)
          - la date de publication (visible dans le ticket Trello)
          - les thèmes (visibles dans le ticket Trello)

      3. Enfin, supprime le frontmatter des nouveaux articles et les urls absolues avec ./scripts/clean-gitbook-actus.sh
      4. Enfin, optimise les images avec pnpm cli optimize images
    `);
  });

program
  .command('utils:geojson-to-ts')
  .description("Génère les types TypeScript à partir d'un fichier GeoJSON")
  .argument('<file>', 'Path to the GeoJSON file')
  .action(async (file) => {
    await runBash(`pnpx quicktype -l ts --prefer-unions --prefer-types --prefer-const-values -o types.ts "${file}"`);
  });

['SIGINT', 'SIGTERM', 'SIGQUIT'].forEach((signal) => {
  process.on(signal, async () => {
    logger.warn('Received stop signal');
    process.exit(2);
  });
});

void (async () => {
  try {
    await warnOnProdDatabase();

    await program.parseAsync();
  } catch (err) {
    console.error('command error', err);
    process.exit(2);
  } finally {
    // disconnect from the database
    await kdb.destroy();
  }
})();
