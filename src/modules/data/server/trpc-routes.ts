import { rateLimitPolicies } from '@/modules/security/server/rate-limit';
import { route, router } from '@/modules/trpc/server';

import { zExportPolygonSummaryInput, zGetDensiteThermiqueLineaireInput, zGetPolygonSummaryInput } from '../constants';
import * as dataService from './service';

// Spatial computations over a drawn area, run once per completed drawing
const heavyReadRoute = route.meta({ rateLimit: rateLimitPolicies.heavyRead });

export const dataRouter = router({
  exportPolygonSummary: heavyReadRoute.input(zExportPolygonSummaryInput).query(async ({ input }) => {
    return await dataService.exportPolygonSummary(input.coordinates, input.format);
  }),
  getDensiteThermiqueLineaire: heavyReadRoute.input(zGetDensiteThermiqueLineaireInput).query(async ({ input }) => {
    return await dataService.getDensiteThermiqueLineaire(input.coordinates);
  }),
  getPolygonSummary: heavyReadRoute.input(zGetPolygonSummaryInput).query(async ({ input }) => {
    return await dataService.getPolygonSummary(input.coordinates);
  }),
});
