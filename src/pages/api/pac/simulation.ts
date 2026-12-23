import type { NextApiRequest } from 'next';

import { zHeatingSimulationInput } from '@/modules/pac/constants';
import { getHeatingSimulation } from '@/modules/pac/server/simulation-service';
import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { handleRouteErrors, requirePostMethod } from '@/server/helpers/server';
import { withCors } from '@/services/api/cors';

const handler = async (req: NextApiRequest) => {
  requirePostMethod(req);

  return getHeatingSimulation(zHeatingSimulationInput.parse(req.body));
};

// Public API consumed by an external simulator: per-IP limit well above a human usage, below a scraping one
export default withCors(handleRouteErrors(handler, { rateLimit: rateLimitPolicies.publicApi }));
