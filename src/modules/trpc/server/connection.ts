import { TRPCError } from '@trpc/server';

import { userRoles, userRolesWithPermissions, userRolesWithPermissionsHeatNetwork } from '@/types/enum/UserRole';

import { type AuthConfig, type Context, t } from './context';
import { createAuthMiddleware } from './middlewares/auth';
import { createDbErrorMiddleware } from './middlewares/db-errors';
import { createLoggingMiddleware } from './middlewares/logging';
import { createRateLimitMiddleware } from './middlewares/rate-limit';

// Create middleware instances
const loggingMiddleware = createLoggingMiddleware(t);
const rateLimitMiddleware = createRateLimitMiddleware(t);
const authMiddleware = createAuthMiddleware(t);
const dbErrorMiddleware = createDbErrorMiddleware(t);

// Create a new procedure type that includes the auth method
type ProcedureWithAuth<T> = T & {
  auth: (config: AuthConfig) => T;
};

// Extended procedure with .auth() method
function createProcedureWithAuth<T extends ReturnType<typeof t.procedure.use>>(baseProcedure: T): ProcedureWithAuth<T> {
  return Object.assign(baseProcedure, {
    auth: (config: AuthConfig) => baseProcedure.meta({ auth: config }) as T,
  });
}

export const router = t.router;

export const route = createProcedureWithAuth(
  t.procedure.use(loggingMiddleware).use(rateLimitMiddleware).use(authMiddleware).use(dbErrorMiddleware)
);
export const routeRole = (roles: Context['user']['role'][]) => route.meta({ auth: { roles } });
export const routeAuthenticated = route.meta({ auth: { authenticated: true } });

/**
 * Procédures pré-configurées par groupe de rôles — à utiliser systématiquement plutôt que `routeRole([...])` inline.
 *
 * - `adminRoute` : admin uniquement.
 * - `demandAccessRoute` : admin + rôles des demandes de raccordement (gestionnaire, collectivite, alec).
 * - `renewableHeatAccessRoute` : admin + CCRT + droits EnR explicites, avec filtrage territorial dans les services.
 * - `permissionAccessRoute` : admin + tous les rôles avec permissions, dont les CCRT.
 * - `authRoute` : tout utilisateur authentifié (tous les rôles).
 */
export const adminRoute = routeRole(['admin']);
export const demandAccessRoute = routeRole(['admin', ...userRolesWithPermissionsHeatNetwork]);
export const renewableHeatAccessRoute = routeRole(['admin', ...userRolesWithPermissions]).use(async ({ ctx, next }) => {
  if (ctx.user.role === 'admin' || ctx.user.role === 'ccrt') {
    return next();
  }
  const permissions = await ctx.getPermissions();
  if (!permissions.some((p) => p.renewable_access === 'read' || p.renewable_access === 'write')) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Permissions invalides' });
  }
  return next({ ctx: { getPermissions: async () => permissions } });
});
export const permissionAccessRoute = routeRole(['admin', ...userRolesWithPermissions]);
export const authRoute = routeRole([...userRoles]);
