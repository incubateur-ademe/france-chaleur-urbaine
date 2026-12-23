# tRPC Module

Ready-to-use tRPC v11 module with authentication, middleware system, and API documentation panel.

## Quick Installation

### 1. Install Dependencies
```bash
# Install dependencies
pnpm add @trpc/server @trpc/client @trpc/react-query @trpc/next superjson zod
pnpm add -D trpc-ui

# Create api

mkdir -p src/pages/api/trpc/[trpc].ts
echo "export { default } from '@/modules/trpc/server/api';" > src/pages/api/trpc/[trpc].ts
echo "export { default } from '@/modules/trpc/server/api-panel';" > src/pages/api/trpc/inde.ts

```

### 2. Integrate with _app.tsx
```typescript
import { trpc } from '@/modules/trpc/client';

function MyApp({ Component, pageProps }: AppProps) {
  return <Component {...pageProps} />;
}

export default trpc.withTRPC(MyApp);
```

### 4. Ready to Use! 🎉
- **API Panel**: http://localhost:3000/api/trpc
- **Health Check**: `curl "http://localhost:3000/api/trpc/healthCheck"`

## Usage

- All routes has to be defined in `src/modules/trpc/server/routes.ts`
- Context is created on france-chaleur-urbaine/src/modules/trpc/server/context.ts

### Create new routes on server

When using trpc in an existing or newly created module

1. Create validation schema in `src/modules/<moduleName>/constants.ts` as it will be used on server and client

2. Create a `src/modules/<moduleName>/server/trpc-routes.ts` with the following

```ts
import { z } from 'zod';

import { zCreateModuleNameInput, zUpdateModuleNameInput } from '@/modules/pro-eligibility-tests/constants';
import { adminRoute, authRoute, demandAccessRoute, route, router, routeRole } from '@/modules/trpc/server';

import * as moduleNamesService from './service';

export const moduleNamesRouter = router({
  create: route.input(zCreateModuleNameInput).mutation(async ({ input, ctx }) => {
    return await moduleNamesService.create(input, ctx);
  }),
  update: route.input(zUpdateModuleNameInput).mutation(async ({ input, ctx }) => {
    return await moduleNamesService.update(input.id, input, {}, ctx);
  }),
  list: authRoute.query(async ({ ctx }) => {
    return await moduleNamesService.list({}, ctx);
  }),
  get: authRoute.input(z.object({ id: z.string() })).query(async ({ input, ctx }) => {
    return await moduleNamesService.get(input.id, {}, ctx);
  }),
  delete: authRoute.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    return await moduleNamesService.remove(input.id, {}, ctx);
  }),
});
```

### Procédures pré-configurées par groupe de rôles

Cinq helpers centralisés dans `@/modules/trpc/server` couvrent tous les besoins. **À utiliser systématiquement** — plus de `routeRole([...])` inline pour éviter la redondance et les incohérences (ex. `admin` oublié dans un tableau).

| Helper | Rôles autorisés | Usage |
| --- | --- | --- |
| `adminRoute` | `admin` uniquement | Administration (listes globales, stats, suppressions) |
| `demandAccessRoute` | `admin`, `gestionnaire`, `collectivite`, `alec` | Connection demands with territorial filtering |
| `renewableHeatAccessRoute` | `admin`, `ccrt` | Renewable-heat demands with territorial filtering |
| `permissionAccessRoute` | `admin`, `gestionnaire`, `collectivite`, `alec`, `ccrt` | Shared permission queries |
| `authRoute` | tous les rôles (`userRoles`) | Utilisateur authentifié quelconque |

Pour les routes publiques (non authentifiées), utiliser `route` directement (pas de `.meta.auth`). Pour un simple "authentifié, rôle indifférent", `routeAuthenticated` est disponible mais `authRoute` est préféré pour rester homogène avec les autres groupes.

3. Add it to `src/modules/trpc/server/routes.ts`

```ts
import { moduleNameRouter } from '@/modules/moduleName/server/trpc-routes';

import { route, router } from './connection';

/**
 * This is the primary router for your server.
 *
 * All routers added in /modules/trpc/routers should be manually added here.
 */
export const appRouter = router({
  // Health check endpoint - no auth required
  healthCheck: route.query(() => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      message: 'tRPC server is running!',
    };
  }),
  moduleName: moduleNameRouter,
});

// Export type definition of API
export type AppRouter = typeof appRouter;
```

### Use routes on frontend

```ts
import trpc, { type RouterOutput } from '@/modules/trpc/client';

const { data: testDetails, isLoading, refetch } = trpc.moduleName.get.useQuery({ id: test.id }, { enabled: viewDetail });
```

## Rate limiting

Every procedure is rate limited per IP by the `rateLimit` middleware (`server/middlewares/rate-limit.ts`). Strategy and tiers: `.ai/context/security.md` (*Rate limiting*).

- **No meta**: `rateLimitPolicies.default`. Nothing to declare for an authenticated or read-only procedure.
- **A tier**: `route.meta({ rateLimit: rateLimitPolicies.publicWrite })`. Mandatory for a public mutation: `server/middlewares/rate-limit.integration.spec.ts` lists the public mutations with their tier and fails on a new one without it.
- **A heavy public read** (spatial computation over a drawn area, export, full list): `rateLimitPolicies.heavyRead`.
- **A custom error message**: spread the tier, `{ ...rateLimitPolicies.authentication, message: '…' }`.
- **`rateLimit: false`** exists in the type but no procedure uses it (same spec).

```typescript
export const demandsRouter = router({
  create: route
    .meta({ rateLimit: rateLimitPolicies.publicWrite })
    .input(zCreateDemandInput)
    .mutation(({ input }) => createDemand(input)),
});
```

The middleware keeps one limiter per procedure path, created at its first call, each with its own counters. A refused call throws `TOO_MANY_REQUESTS`.

**Batching**: a batched HTTP call (`/api/trpc/a.list,a.get`) runs the middleware once per procedure, so each procedure consumes its own counter.

**Opting out of batching (client)**: queries fired in the same tick share one HTTP request, answered when the slowest procedure is done. A slow query that must not hold back the others (the data diagnostic of the admin dashboard, fired with its counters) passes `trpc: { context: { skipBatch: true } }` in its query options and travels alone (`splitLink` in `client/next.ts`).

### Invalidate queries or update cache

Based on the situation, if new data has been received, 2 options can be used:

- Invalidate queries
```ts
  const utils = trpc.useUtils();

  void utils.moduleName.list.invalidate();
  void utils.moduleName.get.invalidate({ id: testId });
```

- Update cache

```ts
  // Update the get cache if it exists for this test
  utils.moduleName.get.setData({ id: testId }, (oldData) => {
    if (oldData) {
      return { ...oldData, name: updatedTest.name };
    }
    return oldData;
  });

  // Update the list cache to reflect the renamed test
  utils.moduleName.list.setData(undefined, (oldData) => {
    if (oldData) {
      return {
        ...oldData,
        items: oldData.items.map((item) => (item.id === testId ? { ...item, name: updatedTest.name } : item)),
      };
    }
    return oldData;
  });
```
