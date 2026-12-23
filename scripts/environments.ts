import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

export const environmentsFile = path.join('scripts', 'environments.json');
const exampleEnvironmentsFile = path.join('scripts', 'environments.example.json');

const zEnvironments = z.record(
  z.string(),
  z.object({
    /** Connection string of the database (through a tunnel opened beforehand when it is not reachable) */
    databaseUrl: z.string().optional(),
    /** Value of the session cookie of an admin, copied from the browser (the second factor rules out a scripted login) */
    sessionToken: z.string().optional(),
    url: z.string(),
  })
);

export type Environment = z.infer<typeof zEnvironments>[string];

export type DatabaseEnvironment = { databaseUrl: string; name: string };

/** Same rule as ~/.pgpass: the file holds database passwords and admin sessions, so only its owner may read it. */
const assertPrivateFile = async (file: string) => {
  const fileStat = await stat(file);
  if (process.platform !== 'win32' && fileStat.mode & 0o077) {
    throw new Error(`${file} est lisible par d'autres utilisateurs de la machine. Lancer : chmod 600 ${file}`);
  }
};

/** Without a local file, the example one is enough for what needs neither a session nor a remote database. */
const readEnvironments = async () => {
  const content = await readFile(environmentsFile, 'utf8').catch(() => undefined);
  if (content === undefined) {
    return zEnvironments.parse(JSON.parse(await readFile(exampleEnvironmentsFile, 'utf8')));
  }
  await assertPrivateFile(environmentsFile);
  return zEnvironments.parse(JSON.parse(content));
};

export const readEnvironment = async (name: string): Promise<Environment> => {
  const environments = await readEnvironments();
  if (!environments[name]) {
    throw new Error(`Environnement « ${name} » inconnu, attendu : ${Object.keys(environments).join(', ')}`);
  }
  return environments[name];
};

export const readDatabaseEnvironment = async (name: string): Promise<DatabaseEnvironment> => {
  const environment = await readEnvironment(name);
  if (!environment.databaseUrl) {
    throw new Error(`Pas de databaseUrl pour « ${name} » dans ${environmentsFile}`);
  }
  return { databaseUrl: environment.databaseUrl, name };
};
