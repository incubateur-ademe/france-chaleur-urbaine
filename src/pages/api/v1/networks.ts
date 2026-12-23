import type { NextApiRequest, NextApiResponse } from 'next';

import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { kdb, sql } from '@/server/db/kysely';
import { handleRouteErrors, streamJsonArray } from '@/server/helpers/server';

// disable the warning for this route as the result is big > 50MB
export const config = {
  api: {
    responseLimit: false,
  },
};

const GET = async (_req: NextApiRequest, res: NextApiResponse) => {
  await streamJsonArray(
    kdb
      .selectFrom('reseaux_de_chaleur')
      .select([
        'id_fcu',
        'Identifiant reseau',
        'nom_reseau',
        'Gestionnaire',
        'Taux EnR&R',
        'contenu CO2',
        'contenu CO2 ACV',
        'reseaux classes as est_classe',
        sql<GeoJSON.Geometry>`st_asgeojson(st_transform(geom, 4326))::jsonb`.as('geom'),
      ])
      .union(
        kdb
          .selectFrom('reseaux_de_froid')
          .select([
            'id_fcu',
            'Identifiant reseau',
            'nom_reseau',
            'Gestionnaire',
            'Taux EnR&R',
            'contenu CO2',
            'contenu CO2 ACV',
            'reseaux classes as est_classe',
            sql<GeoJSON.Geometry>`st_asgeojson(st_transform(geom, 4326))::jsonb`.as('geom'),
          ])
      )
      .stream(),
    res
  );
};

export default handleRouteErrors({ GET }, { rateLimit: rateLimitPolicies.publicApiHeavy });
