import { handleRouteErrors } from '@/server/helpers/server';

/**
 * Health check of the container: answers 200 when the server is up and processes requests. Polled by the container
 * health check (infra/docker-compose.yml), hence public, not logged and not rate limited.
 *
 * It deliberately checks no dependency (database, mail server): removing the container from the proxy or restarting
 * it does not repair a dependency, and would take down the pages that work without it.
 */
const GET = () => ({ status: 'ok' });

export default handleRouteErrors({ GET }, { logRequest: false, rateLimit: false });
