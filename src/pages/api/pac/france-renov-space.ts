import type { NextApiRequest } from 'next';

import { getFranceRenovSpaceByCityCode } from '@/modules/chaleur-renouvelable/server/france-renov-spaces';
import { zFranceRenovSpaceInput } from '@/modules/pac/constants';
import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { handleRouteErrors, requirePostMethod } from '@/server/helpers/server';
import { withCors } from '@/services/api/cors';

const handler = async (req: NextApiRequest) => {
  requirePostMethod(req);

  return getFranceRenovSpaceByCityCode(zFranceRenovSpaceInput.parse(req.body).cityCode);
};

// Public API consumed by an external simulator: per-IP limit well above a human usage, below a scraping one
export default withCors(handleRouteErrors(handler, { rateLimit: rateLimitPolicies.publicApi }));
