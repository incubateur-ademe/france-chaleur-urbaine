import type { NextApiRequest } from 'next';

import { zIncomeOptionsInput } from '@/modules/pac/constants';
import { getIncomeOptions } from '@/modules/pac/server/simulation-service';
import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { handleRouteErrors, requirePostMethod } from '@/server/helpers/server';
import { withCors } from '@/services/api/cors';

const handler = async (req: NextApiRequest) => {
  requirePostMethod(req);

  return getIncomeOptions(zIncomeOptionsInput.parse(req.body));
};

// Public API consumed by an external simulator: per-IP limit well above a human usage, below a scraping one
export default withCors(handleRouteErrors(handler, { rateLimit: rateLimitPolicies.publicApi }));
