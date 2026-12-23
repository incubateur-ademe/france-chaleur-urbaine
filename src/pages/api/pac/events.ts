import type { NextApiRequest } from 'next';

import { zSimulateurPacEventInput } from '@/modules/pac/constants';
import { recordSimulateurPacEvent } from '@/modules/pac/server/tracking-service';
import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { handleRouteErrors, requirePostMethod } from '@/server/helpers/server';
import { withCors } from '@/services/api/cors';

const handler = async (req: NextApiRequest) => {
  requirePostMethod(req);

  return recordSimulateurPacEvent(zSimulateurPacEventInput.parse(req.body));
};

export default withCors(handleRouteErrors(handler, { logRequest: false, rateLimit: rateLimitPolicies.tracking }));
