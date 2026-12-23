# Security Module

Module centralisé pour toutes les fonctionnalités de sécurité du projet : rate limiting, validation d'emails, etc.

## Structure

```
security/
├── AGENTS.md                      # Documentation
└── server/
    ├── rate-limit.ts              # Tiers (rateLimitPolicies) and per-IP limiter (express-rate-limit)
    ├── rate-limit/next-pages.ts   # Promise form for Next.js API routes
    └── pwned-passwords.ts         # Leaked password check
```

## Rate limiting

Strategy, tiers and which route takes which tier: `.ai/context/security.md` (*Rate limiting*). This section covers the implementation.

- `server/rate-limit.ts`
  - `rateLimitPolicies`: the registry of tiers (`{ limit, windowMs }`, optional `message` for the tRPC error). The two tiers shown in the product documentation read their numbers from `businessRules` (`loginAttempts*`, `publicFormSubmissions*`).
  - `createRateLimiter(policy)`: a per-IP `express-rate-limit` limiter with **its own `MemoryStore`**. Create it once per route, at module level.
  - `rateLimitError`: the error a refused request is rejected with (429).
  - `resetRateLimits()`: empties every counter, for tests only (`src/tests/integration-setup.ts` calls it before each integration test, since every test caller has the same mock IP).
- `server/rate-limit/next-pages.ts`: `createNextApiRateLimiter(policy)`, the promise form used by `handleRouteErrors` and `withLoginRateLimit`.

REST routes never call a limiter themselves: `handleRouteErrors` (`src/server/helpers/server.ts`) creates one per route from its `rateLimit` option (default `rateLimitPolicies.default`, `false` to exempt) and runs it before the session lookup. CORS preflights (`OPTIONS`) are not counted.

```ts
export default handleRouteErrors({ GET }, { rateLimit: rateLimitPolicies.publicApi });
```

tRPC: see `src/modules/trpc/AGENTS.md` (*Rate limiting*).

**Never share a store between limiters.** A `MemoryStore` holds a single window: `rateLimit()` writes its `windowMs` into the store it is given, and a counter takes its reset time from the store, not from the limiter. With one shared store, the last limiter created set the window of every route (a 1-minute limit lasting 10 minutes, a 15-minute one lasting 1 minute). `rate-limit.spec.ts` guards this.

The client IP comes from `getClientIp` (`@/server/helpers/request-ip`): `x-real-ip` (set by the ingress router, reliable), then the first `x-forwarded-for` value (client-controlled, fallback), then the socket address.

## Mots de passe compromis (`pwned-passwords.ts`)

`ensurePasswordNotPwned(password, context)` refuse un mot de passe présent dans des fuites publiques, via l'API k-anonymity de Have I Been Pwned : seuls les 5 premiers caractères du SHA-1 sont envoyés, la comparaison se fait localement sur la plage renvoyée (`countPasswordLeaks`). Appelé par le service auth à l'inscription et à la réinitialisation. **Fail open** : si l'API est indisponible, le mot de passe est accepté et un `warn` est journalisé. Désactivable par `PWNED_PASSWORDS_CHECK_ENABLED=false` (forcé à `false` dans les tests via `setup-mocks.ts`).

## Validation d'Emails

La liste des emails interdits est centralisée dans `src/server/config.ts` :

```typescript
const onlyServerConfig = {
  email: {
    notAllowed: ['sample@tst.com', 'sample@email.tst'],
    notAllowedMessage: 'Une erreur est survenue lors de la validation de votre demande',
  },
};
```

**Usage dans schémas Zod** :
```typescript
import { serverConfig } from '@/server/config';

const schema = z.object({
  email: z.email().refine(
    (email) => !serverConfig.email.notAllowed.includes(email),
    { message: serverConfig.email.notAllowedMessage }
  ),
});
```

## Dépendances

- `express-rate-limit` : Library de rate limiting robuste
- `zod` : Pour la validation d'emails

## Architecture

Le module suit le pattern de séparation server/client du projet :
- **server/** : Code backend uniquement (rate limiting, validation)
- Pas de code client dans ce module (sécurité côté serveur uniquement)
