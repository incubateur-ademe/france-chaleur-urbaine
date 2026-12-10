import '@/load-env';

import { createHash } from 'node:crypto';

import { Client, escapeLiteral } from 'pg';

import { getDensiteThermiqueLineaire, getPolygonSummary } from '@/modules/data/server/service';
import { listAdmin } from '@/modules/demands/server/admin-operations';
import { kdb, sql } from '@/server/db/kysely';
import { getDetailedEligibilityStatus } from '@/server/services/addresseInformation';

import { eligibilityPoints, lyonArea, lyonLine } from './scenarios';

/** Service calls behind the HTTP scenarios of the same name. */
const probes: { name: string; run: () => Promise<unknown> }[] = [
  ...eligibilityPoints.map(({ lat, lon, name }) => ({ name: `eligibilite/${name}`, run: () => getDetailedEligibilityStatus(lat, lon) })),
  { name: 'carte/extraction-zone-lyon', run: () => getPolygonSummary(lyonArea) },
  { name: 'carte/densite-thermique-lyon', run: () => getDensiteThermiqueLineaire(lyonLine) },
  { name: 'demandes/liste-admin', run: listAdmin },
];

type CapturedQuery = { text: string; values: unknown[] };

/** Set while a probe runs: the queries it sends are recorded */
let capturedQueries: CapturedQuery[] | undefined;

// The queries are read where the application hands them to the driver: the SQL explained is the one Kysely generated,
// with the values the driver would send.
const { query: sendQuery } = Client.prototype;
Client.prototype.query = function (this: Client, ...args: unknown[]) {
  const [text, values] = args;
  if (capturedQueries && typeof text === 'string') {
    capturedQueries.push({ text, values: Array.isArray(values) ? values : [] });
  }
  return Reflect.apply(sendQuery, this, args);
} as typeof sendQuery;

/** The driver sends every value as untyped text: a quoted literal is typed by PostgreSQL the same way. */
const toLiteral = (value: unknown): string => {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (value instanceof Date) {
    return escapeLiteral(value.toISOString());
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return escapeLiteral(String(value));
  }
  throw new Error(`Paramètre non géré dans une requête capturée : ${JSON.stringify(value)}`);
};

const readMs = (plan: string, pattern: RegExp) => Number(plan.match(pattern)?.[1] ?? 0);

/** Figures of one EXPLAIN (ANALYZE, BUFFERS) output in text format. */
const readPlan = (plan: string) => ({
  executionMs: readMs(plan, /^Execution Time: ([\d.]+) ms/m),
  jitMs: readMs(plan, /^JIT:[\s\S]*?Total ([\d.]+) ms/m),
  planningMs: readMs(plan, /^Planning Time: ([\d.]+) ms/m),
  // The first Buffers line is the one of the root node, which includes its children. "read" counts the blocks that were
  // not in shared_buffers.
  readBlocks: Number(
    plan
      .split(/^Planning/m)[0]
      .match(/^\s+Buffers: (.*)$/m)?.[1]
      .match(/shared(?: hit=\d+)? read=(\d+)/)?.[1] ?? 0
  ),
});

const emptyRun = (): { jitMs: number; planningMs: number; plans: string[]; readBlocks: number } => ({
  jitMs: 0,
  planningMs: 0,
  plans: [],
  readBlocks: 0,
});

const describeInstance = async (client: Client) => {
  const versions = await client.query<{ geos: string; postgis: string; postgresql: string }>(
    "SELECT current_setting('server_version') AS postgresql, postgis_lib_version() AS postgis, postgis_geos_version() AS geos"
  );
  const settings = await client.query<{ name: string; value: string }>(
    `SELECT name, current_setting(name) AS value FROM pg_settings
     WHERE name IN ('shared_buffers', 'effective_cache_size', 'work_mem', 'random_page_cost', 'effective_io_concurrency', 'jit',
       'max_parallel_workers_per_gather', 'max_connections', 'track_io_timing')
     ORDER BY name`
  );
  // Autovacuum only analyzes a table once 50 rows plus 10 % of it have changed: small tables never get statistics,
  // which is harmless. The largest one (size of its rows, out-of-line values excluded) is shown to tell that case from a
  // restored database left without ANALYZE.
  const tablesWithoutStatistics = await client.query<{ name: string; size: string }>(
    `SELECT c.relname AS name, pg_size_pretty(pg_relation_size(c.oid)) AS size
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.reltuples <> 0
       AND NOT EXISTS (SELECT 1 FROM pg_stats s WHERE s.schemaname = n.nspname AND s.tablename = c.relname)
     ORDER BY pg_relation_size(c.oid) DESC`
  );
  const [largestTable] = tablesWithoutStatistics.rows;
  const { geos, postgis, postgresql } = versions.rows[0];
  return [
    `PostgreSQL ${postgresql}, PostGIS ${postgis}, GEOS ${geos}`,
    settings.rows.map(({ name, value }) => `${name}=${value}`).join(', '),
    `Tables sans statistiques du planificateur : ${
      largestTable ? `${tablesWithoutStatistics.rows.length}, la plus grosse : ${largestTable.name} (${largestTable.size})` : 'aucune'
    }`,
  ].join('\n');
};

/**
 * Runs each probe once on the database of DATABASE_URL to collect its queries, then explains every query `runs` times
 * on one connection. A timing is the planning and execution time of all the queries of a probe, as measured by the
 * server: queries the application sends in parallel are added up, and the network is left out.
 */
export const runSqlProbes = async ({ filter, runs, settings }: { filter?: string; runs: number; settings: string[] }) => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    // The read-only mode is asked for at connection time (PGOPTIONS): nothing runs unless the database confirms it, on
    // the connection that explains the queries and on those of the application services.
    const readOnlyModes = [
      (await client.query<{ default_transaction_read_only: string }>('SHOW default_transaction_read_only')).rows[0],
      (await sql<{ default_transaction_read_only: string }>`SHOW default_transaction_read_only`.execute(kdb)).rows[0],
    ];
    if (readOnlyModes.some((mode) => mode.default_transaction_read_only !== 'on')) {
      throw new Error("La session n'est pas en lecture seule : rien n'a été exécuté.");
    }
    for (const setting of settings) {
      const [, name, value] = setting.match(/^([a-z_.]+)=(.+)$/) ?? [];
      if (!name) {
        throw new Error(`Réglage « ${setting} » invalide, attendu : nom=valeur`);
      }
      await client.query(`SET ${name} = ${escapeLiteral(value)}`);
    }
    const instance = await describeInstance(client);

    const results = [];
    for (const probe of probes.filter((probe) => !filter || probe.name.includes(filter))) {
      capturedQueries = [];
      await probe.run();
      // EXPLAIN ANALYZE runs the query: writes are left out. Sorted, because queries sent in parallel are recorded in
      // an order that changes from one run to the next.
      const queries = capturedQueries
        .map(({ text, values }) => text.replace(/\$(\d+)/g, (_, position) => toLiteral(values[Number(position) - 1])))
        .filter((query) => /^\s*(select|with)\b/i.test(query))
        .sort();
      capturedQueries = undefined;

      const timings: number[] = [];
      let lastRun = emptyRun();
      for (let runIndex = 0; runIndex < runs; runIndex++) {
        const run = emptyRun();
        let totalMs = 0;
        for (const query of queries) {
          const { rows } = await client.query<{ 'QUERY PLAN': string }>(`EXPLAIN (ANALYZE, BUFFERS, SETTINGS)\n${query}`);
          const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
          const { executionMs, jitMs, planningMs, readBlocks } = readPlan(plan);
          totalMs += planningMs + executionMs;
          run.jitMs += jitMs;
          run.planningMs += planningMs;
          run.readBlocks += readBlocks;
          run.plans.push(`${query}\n\n${plan}`);
        }
        timings.push(totalMs);
        lastRun = run;
      }

      const sqlText = queries.join('\n');
      results.push({
        bytes: sqlText.length,
        // Two environments that did not receive the same queries (data-dependent paths) are not comparable.
        hash: createHash('sha1').update(sqlText).digest('hex').slice(0, 12),
        jitMs: lastRun.jitMs,
        name: probe.name,
        planningMs: lastRun.planningMs,
        plans: lastRun.plans,
        queries: queries.length,
        readBlocks: lastRun.readBlocks,
        status: 200,
        timings,
      });
    }
    return { instance, results };
  } finally {
    await client.end();
    await kdb.destroy();
  }
};
