import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCommand } from '@commander-js/extra-typings';

import { type Scenario, scenarios } from './scenarios';

const benchDirectory = path.join('scripts', 'bench');
const environmentsFile = path.join(benchDirectory, 'environments.json');
const exampleEnvironmentsFile = path.join(benchDirectory, 'environments.example.json');
const resultsDirectory = path.join(benchDirectory, 'results');

type Environment = {
  /** Connection string of the database, for the `sql` command (through a tunnel opened beforehand when it is not reachable) */
  databaseUrl?: string;
  /** Value of the session cookie of an admin, copied from the browser (the second factor rules out a scripted login) */
  sessionToken?: string;
  url: string;
};

type ScenarioResult = {
  bytes: number;
  /** Hash of the last response body: the same data must give the same hash on every environment */
  hash: string;
  name: string;
  /** HTTP status of the last answer, 0 when none came within the time limit */
  status: number;
  /** Duration of each run in milliseconds, in order: the first one hits whatever is cold */
  timings: number[];
};

type BenchResult = { date: string; environment: string; results: ScenarioResult[]; url: string };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const formatMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 1 : 0)} ms`);
const formatBytes = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} Mo` : `${Math.ceil(bytes / 1000)} ko`);

const printTable = (rows: string[][]) => {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  for (const row of rows) {
    console.info(row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]))).join('  '));
  }
};

/** Without a local file, the example one is enough for the scenarios that need no session. */
const readEnvironment = async (name: string): Promise<Environment> => {
  const environments: Record<string, Environment> = JSON.parse(
    await readFile(environmentsFile, 'utf8').catch(() => readFile(exampleEnvironmentsFile, 'utf8'))
  );
  if (!environments[name]) {
    throw new Error(`Environnement « ${name} » inconnu, attendu : ${Object.keys(environments).join(', ')}`);
  }
  return environments[name];
};

/** Result files are named after the environment and the time of the run. */
const resultFilePath = async (name: string) => {
  await mkdir(resultsDirectory, { recursive: true });
  return path.join(resultsDirectory, `${name}-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}`);
};

/** A request that takes longer measures nothing useful and would hold the whole run: it is given up. */
const requestTimeoutMs = 120_000;

const isTimeout = (error: unknown) => error instanceof Error && error.name === 'TimeoutError';

const request = (environment: Environment, requestPath: string, init: RequestInit) =>
  fetch(new URL(requestPath, environment.url), { ...init, signal: AbortSignal.timeout(requestTimeoutMs) }).catch((error: Error) => {
    if (isTimeout(error)) {
      throw error;
    }
    throw new Error(`${environment.url} ne répond pas (${error.cause instanceof Error ? error.cause.message : error.message})`);
  });

/** Median of a scenario, or what went wrong (status 0: no answer within the time limit). */
const formatOutcome = (result: Pick<ScenarioResult, 'status' | 'timings'>) =>
  result.status === 200
    ? formatMs(median(result.timings))
    : result.status === 0
      ? `sans réponse en ${requestTimeoutMs / 1000} s`
      : `HTTP ${result.status}`;

/** NextAuth prefixes its session cookie with `__Secure-` when the site is served over HTTPS. */
const sessionCookie = (environment: Environment) =>
  `${environment.url.startsWith('https://') ? '__Secure-' : ''}next-auth.session-token=${environment.sessionToken}`;

/**
 * Fails before any measurement when the session is not the one of an admin: an authenticated scenario would otherwise
 * time a refusal.
 */
const checkAdminSession = async (environment: Environment) => {
  const response = await request(environment, '/api/auth/session', { headers: { Cookie: sessionCookie(environment) } });
  const session: { mfaPending?: boolean; user?: { active?: boolean; role?: string } } = await response.json();
  const problem = session.mfaPending
    ? 'le second facteur est manquant ou expiré (valable 12 heures)'
    : !session.user
      ? "le jeton n'est pas reconnu (expiré, ou copié depuis un autre environnement)"
      : session.user.role !== 'admin' || !session.user.active
        ? `le compte a le rôle ${session.user.role}, pas admin`
        : undefined;
  if (problem) {
    throw new Error(
      `Session refusée par ${environment.url} : ${problem}. Attendu dans sessionToken : la valeur du cookie ${sessionCookie(environment).split('=')[0]} d'un admin connecté.`
    );
  }
};

const runScenario = async (environment: Environment, scenario: Scenario, defaultRuns: number): Promise<ScenarioResult> => {
  const result: ScenarioResult = { bytes: 0, hash: '', name: scenario.name, status: 0, timings: [] };

  for (let run = 0; run < (scenario.runs ?? defaultRuns); run++) {
    const start = performance.now();
    const answer = await request(environment, scenario.path, {
      body: scenario.body === undefined ? undefined : JSON.stringify(scenario.body),
      headers: {
        ...(scenario.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(scenario.auth ? { Cookie: sessionCookie(environment) } : {}),
      },
      method: scenario.body === undefined ? 'GET' : 'POST',
    })
      .then(async (response) => ({ body: Buffer.from(await response.arrayBuffer()), response }))
      .catch((error: unknown) => {
        if (isTimeout(error)) {
          return undefined;
        }
        throw error;
      });
    if (!answer) {
      result.timings.push(requestTimeoutMs);
      result.status = 0;
      break;
    }
    const { body, response } = answer;
    result.timings.push(performance.now() - start);
    result.bytes = body.length;
    result.hash = createHash('sha1').update(body).digest('hex').slice(0, 12);
    result.status = response.status;

    // A failed request (rate limit, expired session, server error) measures nothing: no need to repeat it.
    if (!response.ok) {
      break;
    }
  }
  return result;
};

const program = createCommand().name('bench').description('Measures the response times of the main endpoints of an environment');

program
  .command('run')
  .description(`Runs the scenarios against an environment of ${environmentsFile}`)
  .argument('<environment>', 'Environment name')
  .option('--runs <count>', 'Runs per scenario', '10')
  .option('--filter <text>', 'Only the scenarios whose name contains this text')
  .action(async (environmentName, options) => {
    const environment = await readEnvironment(environmentName);

    const selectedScenarios = scenarios.filter(
      (scenario) => (!options.filter || scenario.name.includes(options.filter)) && (!scenario.auth || environment.sessionToken)
    );
    if (!environment.sessionToken) {
      console.warn('Pas de sessionToken pour cet environnement : les scénarios authentifiés sont ignorés.\n');
    } else if (selectedScenarios.some((scenario) => scenario.auth)) {
      await checkAdminSession(environment);
    }

    if (selectedScenarios.length === 0) {
      throw new Error('Aucun scénario à lancer.');
    }

    const results: ScenarioResult[] = [];
    for (const scenario of selectedScenarios) {
      const result = await runScenario(environment, scenario, Number(options.runs));
      results.push(result);
      console.info(`${result.name}: ${formatOutcome(result)}`);
    }

    console.info('');
    printTable([
      ['Scénario', 'HTTP', 'Taille', '1er appel', 'Médiane', 'Min', 'Max'],
      ...results.map((result) => [
        result.name,
        result.status === 0 ? '-' : String(result.status),
        formatBytes(result.bytes),
        formatMs(result.timings[0]),
        formatMs(median(result.timings)),
        formatMs(Math.min(...result.timings)),
        formatMs(Math.max(...result.timings)),
      ]),
    ]);

    const resultFile = `${await resultFilePath(environmentName)}.json`;
    await writeFile(
      resultFile,
      JSON.stringify(
        { date: new Date().toISOString(), environment: environmentName, results, url: environment.url } satisfies BenchResult,
        null,
        2
      )
    );
    console.info(`\nRésultat enregistré dans ${resultFile}`);
    if (results.some((result) => result.status === 429)) {
      console.warn('HTTP 429 : limite de débit atteinte, relancer ces scénarios plus tard (--filter).');
    }
  });

program
  .command('compare')
  .description('Compares the medians of two result files')
  .argument('<reference>', 'Result file used as the reference')
  .argument('<candidate>', 'Result file compared to the reference')
  .action(async (referenceFile, candidateFile) => {
    const [reference, candidate]: BenchResult[] = await Promise.all(
      [referenceFile, candidateFile].map(async (file) => JSON.parse(await readFile(file, 'utf8')))
    );

    printTable([
      ['Scénario', reference.environment, candidate.environment, 'Rapport', 'Réponse'],
      ...reference.results.flatMap((referenceResult) => {
        const candidateResult = candidate.results.find((result) => result.name === referenceResult.name);
        if (!candidateResult) {
          return [];
        }
        const [referenceMedian, candidateMedian] = [median(referenceResult.timings), median(candidateResult.timings)];
        const failed = referenceResult.status !== 200 || candidateResult.status !== 200;
        return [
          [
            referenceResult.name,
            formatOutcome(referenceResult),
            formatOutcome(candidateResult),
            failed ? '' : `×${(candidateMedian / referenceMedian).toFixed(2)}`,
            // Same size with another hash: most likely the same rows in another order (queries without ORDER BY).
            failed
              ? ''
              : referenceResult.hash === candidateResult.hash
                ? 'identique'
                : referenceResult.bytes === candidateResult.bytes
                  ? 'même taille'
                  : 'différente',
          ],
        ];
      }),
    ]);
  });

program
  .command('sql')
  .description('Explains the SQL queries behind the scenarios on the database of an environment (databaseUrl)')
  .argument('<environment>', 'Environment name')
  .option('--runs <count>', 'Runs per query', '3')
  .option('--filter <text>', 'Only the scenarios whose name contains this text')
  .option('--set <settings...>', 'Session settings to try, such as jit=off or work_mem=64MB')
  .action(async (environmentName, options) => {
    const { databaseUrl } = await readEnvironment(environmentName);
    if (!databaseUrl) {
      throw new Error(`Pas de databaseUrl pour « ${environmentName} » dans ${environmentsFile}`);
    }
    // The application services read their database from the environment. Every session is read-only, so that no probe
    // can write to the database it measures, and a runaway query is cut after two minutes.
    process.env.DATABASE_URL = databaseUrl;
    process.env.PGOPTIONS = '-c default_transaction_read_only=on -c statement_timeout=120000';
    // Loaded on demand: unlike the other commands, this one loads the application.
    const { runSqlProbes } = await import('./sql');
    const settings = options.set ?? [];
    const { instance, results } = await runSqlProbes({ filter: options.filter, runs: Number(options.runs), settings });
    if (results.length === 0) {
      throw new Error('Aucun scénario à lancer.');
    }

    console.info(`${instance}${settings.length ? `\nRéglages de session : ${settings.join(', ')}` : ''}\n`);
    printTable([
      ['Scénario', 'Requêtes', 'Médiane', 'Min', 'Max', 'Planification', 'JIT', 'Blocs lus'],
      ...results.map((result) => [
        result.name,
        String(result.queries),
        formatMs(median(result.timings)),
        formatMs(Math.min(...result.timings)),
        formatMs(Math.max(...result.timings)),
        formatMs(result.planningMs),
        formatMs(result.jitMs),
        String(result.readBlocks),
      ]),
    ]);

    const environmentLabel = [environmentName, 'sql', ...settings].join('-');
    const resultFile = await resultFilePath(environmentLabel);
    await writeFile(
      `${resultFile}.json`,
      JSON.stringify(
        {
          date: new Date().toISOString(),
          environment: environmentLabel,
          results: results.map(({ plans: _plans, ...result }) => result),
          url: instance,
        } satisfies BenchResult,
        null,
        2
      )
    );
    await writeFile(
      `${resultFile}.plans.txt`,
      `${instance}\n\n${results.map(({ name, plans }) => plans.map((plan, index) => `== ${name} : requête ${index + 1} sur ${plans.length}\n${plan}`).join('\n\n')).join('\n\n')}\n`
    );
    console.info(`\nRésultat enregistré dans ${resultFile}.json, plans de la dernière passe dans ${resultFile}.plans.txt`);
  });

await program.parseAsync().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
