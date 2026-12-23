import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';

import type { DatabaseEnvironment } from '@cli/environments';
import { Client, escapeIdentifier } from 'pg';
import prompts from 'prompts';

type CopyTablesParams = {
  /** Disables the foreign keys of the target during the import (needs a superuser role) */
  noConstraints: boolean;
  source: DatabaseEnvironment;
  tables: string[];
  target: DatabaseEnvironment;
};

/** The only environment written without confirmation: tunnels also listen on localhost, so the host says nothing. */
const LOCAL_ENVIRONMENT = 'local';

/** pg_dump must be at least as recent as the most recent server (preprod runs PostgreSQL 18). */
const CLIENT_IMAGE = 'postgis/postgis:18-3.7';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Replaces the content of the tables of the target with the content of the source, data only: the tables must exist
 * on both sides with the same columns. The target is emptied and loaded in one transaction, so it keeps its content
 * if anything fails, and its readers are never blocked. Writing anywhere else than the local database asks to type
 * the name of the target, after showing how many rows are replaced.
 */
export async function copyTables({ noConstraints, source, tables, target }: CopyTablesParams) {
  if (source.name === target.name) {
    throw new Error(`La source et la cible sont le même environnement : ${source.name}`);
  }
  await Promise.all([assertTablesExist(source, tables), assertTablesExist(target, tables)]);

  // Without foreign keys nothing cascades: the triggers that carry the ON DELETE actions do not fire.
  const sideEffects = noConstraints ? [] : await findDeleteSideEffects(target, tables);
  sideEffects.forEach((sideEffect) => {
    console.warn(`Attention : ${sideEffect}`);
  });

  if (target.name === LOCAL_ENVIRONMENT) {
    await transferTables({ noConstraints, source, tables, target });
    console.info(`Copie terminée : ${source.name} → ${target.name}`);
    return;
  }

  const [sourceCounts, targetCountsBefore] = await Promise.all([countRows(source, tables), countRows(target, tables)]);
  console.info(`Source : ${describeEnvironment(source)}`);
  console.info(`Cible  : ${describeEnvironment(target)}`);
  console.table(
    Object.fromEntries(
      tables.map((table) => [table, { 'lignes cible (remplacées)': targetCountsBefore[table], 'lignes source': sourceCounts[table] }])
    ),
    ['lignes source', 'lignes cible (remplacées)']
  );
  const { answer } = (await prompts({
    message: `Tapez « ${target.name} » pour remplacer le contenu de ces tables sur ${target.name}`,
    name: 'answer',
    type: 'text',
  })) as { answer?: string };
  if (answer !== target.name) {
    throw new Error(`Confirmation invalide : rien n'a été modifié sur ${target.name}.`);
  }

  await transferTables({ noConstraints, source, tables, target });

  const targetCountsAfter = await countRows(target, tables);
  console.table(
    Object.fromEntries(
      tables.map((table) => [
        table,
        {
          'lignes cible après': targetCountsAfter[table],
          'lignes cible avant': targetCountsBefore[table],
          'lignes source': sourceCounts[table],
        },
      ])
    ),
    ['lignes source', 'lignes cible avant', 'lignes cible après']
  );
  const mismatchedTables = tables.filter((table) => targetCountsAfter[table] !== sourceCounts[table]);
  if (mismatchedTables.length > 0) {
    console.warn(
      `Écart entre la source et la cible sur ${mismatchedTables.join(', ')} : à vérifier, sauf si la source a été modifiée pendant la copie.`
    );
  }
  console.info(`Copie terminée : ${source.name} → ${target.name}`);
}

/**
 * libpq variables of a connection string. The clients run in a container and read their connection from their
 * environment: a password passed as an argument would show in the process list.
 */
export const toClientVariables = (databaseUrl: string, platform: NodeJS.Platform = process.platform) => {
  const url = new URL(databaseUrl);
  const sslMode = url.searchParams.get('sslmode');
  return {
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    // Only on Linux does the container share the network of the host
    PGHOST: platform !== 'linux' && LOCAL_HOSTS.includes(url.hostname) ? 'host.docker.internal' : url.hostname,
    PGPASSWORD: decodeURIComponent(url.password),
    PGPORT: url.port || '5432',
    // `no-verify` only exists in node-postgres: libpq calls it `require`
    PGSSLMODE: sslMode === 'no-verify' ? 'require' : (sslMode ?? 'prefer'),
    PGUSER: decodeURIComponent(url.username),
  };
};

const describeEnvironment = (environment: DatabaseEnvironment) => {
  const variables = toClientVariables(environment.databaseUrl, 'linux');
  return `${environment.name} (${variables.PGUSER}@${variables.PGHOST}:${variables.PGPORT}/${variables.PGDATABASE})`;
};

const query = async <Row extends Record<string, unknown>>(environment: DatabaseEnvironment, text: string, values: unknown[] = []) => {
  const client = new Client({ connectionString: environment.databaseUrl });
  await client.connect().catch((error: Error) => {
    throw new Error(`Connexion impossible à ${describeEnvironment(environment)} : ${error.message}. Le tunnel est-il ouvert ?`);
  });
  try {
    const result = await client.query<Row>(text, values);
    return result.rows;
  } finally {
    await client.end();
  }
};

const assertTablesExist = async (environment: DatabaseEnvironment, tables: string[]) => {
  const missingTables = await query<{ name: string }>(
    environment,
    'SELECT name FROM unnest($1::text[]) AS name WHERE to_regclass(quote_ident(name)) IS NULL',
    [tables]
  );
  if (missingTables.length > 0) {
    throw new Error(
      `Tables absentes de ${environment.name} : ${missingTables.map((table) => table.name).join(', ')} (migrations à jour ?)`
    );
  }
};

const countRows = async (environment: DatabaseEnvironment, tables: string[]) => {
  const [counts] = await query<Record<string, string | number>>(
    environment,
    `SELECT ${tables.map((table) => `(SELECT count(*) FROM ${escapeIdentifier(table)}) AS ${escapeIdentifier(table)}`).join(', ')}`
  );
  return Object.fromEntries(tables.map((table) => [table, Number(counts[table])]));
};

/** What emptying the tables does to the rows of the other tables that reference them. */
const findDeleteSideEffects = async (target: DatabaseEnvironment, tables: string[]) => {
  const references = await query<{ action: string; emptied_table: string; referencing_table: string }>(
    target,
    `SELECT conrelid::regclass::text AS referencing_table, confrelid::regclass::text AS emptied_table, confdeltype AS action
     FROM pg_constraint
     WHERE contype = 'f'
       AND confdeltype IN ('c', 'n', 'd')
       AND confrelid IN (SELECT to_regclass(quote_ident(name)) FROM unnest($1::text[]) AS name)
       AND conrelid NOT IN (SELECT to_regclass(quote_ident(name)) FROM unnest($1::text[]) AS name)`,
    [tables]
  );
  return references.map((reference) =>
    reference.action === 'c'
      ? `vider ${reference.emptied_table} supprime en cascade les lignes de ${reference.referencing_table} qui y sont rattachées`
      : `vider ${reference.emptied_table} efface la référence portée par les lignes de ${reference.referencing_table}`
  );
};

const clientCommand = (environment: DatabaseEnvironment, command: string[]) => {
  const variables = toClientVariables(environment.databaseUrl);
  return {
    // --init: pg_dump and psql would ignore the stop signals as first process of their container. The signals go to
    // the whole process group, so that Ctrl-C also stops a pg_dump started by a shell.
    args: [
      'run',
      '--rm',
      '--init',
      '--env',
      'TINI_KILL_PROCESS_GROUP=1',
      '--interactive',
      '--network',
      'host',
      ...Object.keys(variables).flatMap((variable) => ['--env', variable]),
      CLIENT_IMAGE,
      ...command,
    ],
    env: { ...process.env, ...variables },
  };
};

/**
 * HACK: pg_dump 17+ starts its dumps with `SET transaction_timeout`, a setting PostgreSQL 16 rejects. Remove once no
 * database runs PostgreSQL 16 anymore (local `db` of docker-compose.yml).
 */
const DUMP_WITHOUT_TRANSACTION_TIMEOUT = 'pg_dump "$@" | sed "0,/^SET transaction_timeout = 0;$/{//d}"';

/**
 * Streams the dump of the source into a transaction of the target. The transaction is only committed once pg_dump
 * has ended without error: an interrupted dump leaves the target as it was.
 */
const transferTables = async ({ noConstraints, source, tables, target }: CopyTablesParams) => {
  const quotedTables = tables.map((table) => escapeIdentifier(table));
  const dumpCommand = clientCommand(source, [
    'bash',
    '-o',
    'pipefail',
    '-c',
    DUMP_WITHOUT_TRANSACTION_TIMEOUT,
    'pg_dump',
    '--data-only',
    ...quotedTables.flatMap((table) => ['--table', table]),
  ]);
  const loadCommand = clientCommand(target, ['psql', '--no-psqlrc', '--quiet', '--output', '/dev/null', '--set', 'ON_ERROR_STOP=1']);
  const dump = spawn('docker', dumpCommand.args, { env: dumpCommand.env, stdio: ['ignore', 'pipe', 'inherit'] });
  const load = spawn('docker', loadCommand.args, { env: loadCommand.env, stdio: ['pipe', 'inherit', 'inherit'] });
  const dumpExit = once(dump, 'close');
  const loadExit = once(load, 'close');
  // A psql that stopped on an error closes its input: its exit code reports the failure.
  load.stdin.on('error', () => undefined);

  console.info(`Copie de ${tables.join(', ')} : ${source.name} → ${target.name}...`);
  load.stdin.write(
    [
      'BEGIN;',
      ...(noConstraints ? ['SET LOCAL session_replication_role = replica;'] : []),
      ...quotedTables.map((table) => `DELETE FROM ${table};`),
      '',
    ].join('\n')
  );
  const isTransferred = await pipeline(dump.stdout, load.stdin, { end: false }).then(
    () => true,
    () => false
  );
  if (!isTransferred) {
    dump.kill();
  }
  const [dumpCode] = await dumpExit;
  const isComplete = isTransferred && dumpCode === 0;
  load.stdin.end(isComplete ? 'COMMIT;\n' : 'ROLLBACK;\n');
  const [loadCode] = await loadExit;
  if (!isComplete || loadCode !== 0) {
    throw new Error(`Copie interrompue (pg_dump : code ${dumpCode}, psql : code ${loadCode}) : ${target.name} n'a pas été modifié.`);
  }
};
