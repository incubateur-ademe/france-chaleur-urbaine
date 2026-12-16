import { z } from 'zod';

import { syncDemandArrondissementCodes } from '@/modules/demands/server/eligibility';
import { createGeometryExpression } from '@/modules/geo/server/helpers';
import { kdb, sql } from '@/server/db/kysely';
import type { Logger } from '@/server/helpers/logger';
import { fetchJSON } from '@/utils/network';

import { defineImportFunc, type ImportOptions } from '../import';

// IGN ADMIN EXPRESS COG, layer of the municipal arrondissements (Paris, Lyon, Marseille), served by the Géoplateforme
// https://geoservices.ign.fr/adminexpress
const WFS_URL = 'https://data.geopf.fr/wfs/ows';
const WFS_LAYER = 'ADMINEXPRESS-COG.LATEST:arrondissement_municipal';

const zArrondissementFeature = z.object({
  geometry: z.object({
    coordinates: z.array(z.array(z.array(z.array(z.number())))),
    type: z.literal('MultiPolygon'),
  }),
  properties: z.object({
    code_insee: z.string().length(5),
    code_insee_de_la_commune_de_rattach: z.string().length(5),
    nom_officiel: z.string().min(1),
  }),
});

const zArrondissementCollection = z
  .object({
    features: z.array(zArrondissementFeature).min(1),
    numberMatched: z.number(),
  })
  // a truncated answer would silently detach the demands of the missing arrondissements
  .refine((collection) => collection.features.length === collection.numberMatched, {
    message: 'The WFS answer does not hold every arrondissement of the layer',
  });

export type ArrondissementFeature = z.infer<typeof zArrondissementFeature>;

/**
 * Replaces the municipal arrondissements by the given ones, then realigns the arrondissement of every demand, in one transaction.
 */
export const importArrondissementFeatures = async (
  features: ArrondissementFeature[],
  { dryRun, logger }: Required<ImportOptions> & { logger: Logger }
) => {
  if (dryRun) {
    logger.info(`🧪 Simulation : ${features.length} arrondissements municipaux seraient importés, aucune modification`);
    return { arrondissements: features.length, updatedDemands: 0 };
  }

  const updatedDemands = await kdb.transaction().execute(async (transaction) => {
    await transaction.deleteFrom('ign_arrondissements_municipaux').execute();
    await transaction
      .insertInto('ign_arrondissements_municipaux')
      .values(
        features.map(({ geometry, properties }) => ({
          geom: sql<string>`ST_Multi(${createGeometryExpression(geometry, 4326)})`,
          insee_arm: properties.code_insee,
          insee_com: properties.code_insee_de_la_commune_de_rattach,
          nom: properties.nom_officiel,
        }))
      )
      .execute();
    return syncDemandArrondissementCodes(transaction);
  });

  logger.info(`🎉 ${features.length} arrondissements municipaux importés, ${updatedDemands} demande(s) rattachée(s) ou mise(s) à jour`);
  return { arrondissements: features.length, updatedDemands };
};

export const importArrondissementsMunicipaux = defineImportFunc(async ({ logger, options }) => {
  logger.info('⬇️ Téléchargement des arrondissements municipaux (IGN ADMIN EXPRESS)');
  const collection = zArrondissementCollection.parse(
    await fetchJSON(WFS_URL, {
      params: {
        OUTPUTFORMAT: 'application/json',
        REQUEST: 'GetFeature',
        SERVICE: 'WFS',
        SRSNAME: 'EPSG:4326',
        TYPENAMES: WFS_LAYER,
        VERSION: '2.0.0',
      },
    })
  );

  await importArrondissementFeatures(collection.features, { dryRun: options?.dryRun ?? false, logger });
});
