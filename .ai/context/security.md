# Security

## Authentication

- **NextAuth.js v4**, Credentials provider (email/password, bcrypt). JWT-based sessions (stateless).
- Config: `src/server/authentication.ts` + `src/pages/api/auth/[...nextauth].ts`.
- Session access:
  - Server (tRPC): `ctx.user`, `ctx.userId`, `ctx.isAuthenticated`.
  - Server (`getServerSideProps`): `const session = await auth()`.
  - Client: `const { data: session } = useSession()`.
- **JWT only contains the user ID (`sub`).** Role, email, etc. are loaded fresh from the DB on every session access via `getUserSession()` (60 s per-process cache).
- **Deactivated or deleted accounts get no session**: `getServerSession` (`src/server/authentication.ts`) returns `null` unless `session.user.active`. Every server entry point (tRPC context, `handleRouteErrors`, `withAuthentication`) goes through it — never call next-auth's `getServerSession` directly.
- **Brute-force protection**: credentials sign-in is rate limited per IP by `withLoginRateLimit` (`src/modules/auth/server/login-rate-limit.ts`); registration, password-reset requests and password changes take the same `authentication` tier, each with its own counter (see *Rate limiting*). Failed logins are logged at `warn` with a non-reversible `email_fingerprint` (never the email itself).
- **Password policy**: length only, `zPassword` (`src/utils/validation.ts`) = `businessRules.passwordMinLength` (12) to 100 chars, no composition rule; `passwordHint` is the hint shown on creation forms. Never add per-form password schemas.
- **Admin second factor (TOTP)**: enabled when `ADMIN_MFA_ENCRYPTION_KEY` is set (`src/modules/auth/server/mfa.ts`); `src/server/config.ts` refuses to start a deployed environment (`APP` set, not a review app) without it. The NextAuth session callback returns `{ expires, mfaPending: true }` (no `user`) for an admin whose JWT `mfaVerifiedAt` is missing or older than `businessRules.adminMfaValidityHours`, so every entry point built on `getServerSession` (and `useSession()` client-side) sees no session until the code is checked. `getPendingMfaUserId()` (`src/server/authentication.ts`) is the only read of that pending state: `withAuthentication` and `/connexion` redirect to `/connexion/verification`, which enrolls (QR code, secret AES-256-GCM encrypted in `users.totp_secret`, pending until the first valid code) then signs in through the `mfa` CredentialsProvider (`signIn('mfa', { code })`), which sets `mfaVerifiedAt` on the JWT. Replay is refused by a conditional update claiming `users.totp_last_used_step` (safe under concurrency); wrong codes are traced (`user_mfa_failed`) and lock the account check for `adminMfaLockMinutes` after `adminMfaFailedAttemptsLimit` consecutive failures (`totp_failed_attempts` / `totp_locked_until`), on top of the per-IP login rate limiter. Enrollment and admin reset notify the account by email (detection only: between the password and the enrollment the account is password-only, so every admin enrolls on rollout day). The encryption at rest covers a leaked dump/backup, not a compromised runtime (the key lives with the other env secrets); losing the key = clear every `totp_*` column and re-enroll. Lost phone → `auth.resetUserMfa` (admin only, event `user_mfa_reset`) from `/admin/users`. Impersonation re-encodes the JWT by spread, so the flag survives it.
- **Leaked passwords**: `ensurePasswordNotPwned` (`src/modules/security/server/pwned-passwords.ts`) is called by the auth service on registration and password reset (Have I Been Pwned k-anonymity, 5-char SHA-1 prefix only, fails open when the API is down, `PWNED_PASSWORDS_CHECK_ENABLED`).

## Authorization

### User roles

```ts
enum USER_ROLE {
  ADMIN = 'admin',                 // Full access, can impersonate
  GESTIONNAIRE = 'gestionnaire',   // Network operator — demands for assigned networks
  COLLECTIVITE = 'collectivite',   // Local authority — demands for their territory
  ALEC = 'alec',                   // Local energy agency — demands for their territory
  PROFESSIONNEL = 'professionnel', // Bulk testing, demand submission
}
```

Admin can impersonate any role from `/admin/impostures`, optionally anonymizing PII (stored in the impersonation JWT). See `src/modules/config/server/context-builder.ts`. Full-profile impersonation (the session becomes the target account: id, email, DB permissions) exists for local development only: `NEXT_PUBLIC_IMPERSONATION_ALLOW_FULL_PROFILE=true` (`clientConfig.allowFullImpersonation`, read server-side through `serverConfig`, never set on a deployed environment), triggered from `/admin/users`; the JWT carries `impersonatedProfile.userId` and the NextAuth session callback drops it when the flag is off.

### Permissions system

Connection demand routes use `userRolesWithPermissionsHeatNetwork`. Renewable heat routes require admin, CCRT or an explicit renewable grant. Always filter each demand by its domain and scope. A read grant never authorizes notes, message history or writes.

`rcu_access` and `renewable_access` are independent (`none`, `read`, `write`). Null denotes a legacy role-based grant. Local authorities default to read on territories. A network write grant covers assigned demands in its sector. A territorial write grant only covers unassigned connection demands. New grants are reviewed in `permissions/server/access-requests.ts` and applied atomically at the last decision.

Stored in the `user_permissions` table (**not** in session/JWT). Each row links a user to a resource. Key module: `src/modules/permissions/` (types, server service, tRPC routes, client editor).

| Permission type | Roles | resource_id | Demand column matched |
|----------------|-------|-------------|----------------------|
| `reseau_existant` | gestionnaire | FCU network ID (id_fcu) | `demands.network_id` |
| `reseau_en_construction` | gestionnaire | Zone ID (standalone networks under construction only) | `demands.network_id` |
| `commune` | collectivite, alec | INSEE code | `demands.commune_code` |
| `epci` | collectivite, alec | EPCI code | `demands.epci_code` |
| `ept` | collectivite, alec | EPT code | `demands.ept_code` |
| `departement` | collectivite, alec | Department code | `demands.departement_code` |
| `region` | collectivite, alec | Region code | `demands.region_code` |
| `national` | collectivite, alec | NULL | No filter (all validated) |
| `organization` | gestionnaire (national/pilote) | Organization id (uuid) | Demands whose network's `organization_id` matches (derived via subquery, not a `demands` column) |
| `custom_territory` | collectivite, alec, ccrt | `custom_territories.id` (uuid) | `demands.custom_territory_ids` (uuid[] denormalized from `commune_code`, see `src/modules/custom-territories/AGENTS.md`) |

An extension linked to a heat network holds no permission and no demand: its demands are assigned to the parent network (`demands.extension_id` keeps the extension, see `src/modules/demands/AGENTS.md`), so a `reseau_existant` permission covers them by plain equality on `network_id`. `syncLinkedNetworkFields` converts any permission on a linked extension into one on its parent; the permission autocomplete does not offer linked extensions.

**Territory restriction of a network permission** (`user_permissions.territory_codes`, null = whole network): INSEE codes of communes or municipal arrondissements; the permission then only matches the demands of its network whose `commune_code` or `arrondissement_code` is one of them. It lives on the permission row, so every reader applies it next to the network equality: `buildDemandAccessFilter` (unrestricted permissions keep the exact same SQL), `matchesNetworkAffectation`, and the joins on `user_permissions` through `networkPermissionCoversTerritory` (`getUsersWithAccessToDemand`, `buildDemandPermissionHoldersQuery`, the manager notification crons, the contact-check reminder). A new query that joins `user_permissions` on a network must add that predicate. `getUserPermissions` only returns `territory_codes` on the permissions that carry one. An `organization` permission has no restriction; the municipal arrondissements are no permission type of their own.

`buildDemandAccessFilter` partitions permissions in **4 buckets** (network / organization / custom territory / territory): an `organization` perm grants access to all demands of the org's networks (1 perm instead of N). In-memory matchers compare `demand.network_organization_id` (resolved by join). Deleting an org or a custom territory must call `removePermissionFromAllUsers` (no FK on `user_permissions.resource_id`). A `custom_territory` perm behaves like a territory perm (triage on unassigned connection demands for collectivité / ALEC, renewable-heat workspace and notifications for CCRT — the role group still gates each workspace) and is matched with `custom_territory_ids @> ARRAY[id]::uuid[]` in list filters and `resource_id = ANY(custom_territory_ids::text[])` in joins on `user_permissions` — never cast `resource_id` to uuid in an `OR` with other permission types (no short-circuit in Postgres).

Access check flow:
1. `getUserPermissions(userId)` loads from DB — or `ctx.getPermissions()` for impersonation-aware access.
2. `buildDemandAccessFilter(user, permissions)` → Kysely callback for DB-level filtering.
3. `canUserAccessDemand(user, permissions, demand)` → single demand, in memory.
4. `isUserResponsibleForDemand(user, permissions, demand)` → must *process* (narrower than access).

⚠️ `resource_id` is **TEXT**, but `demands.network_id` is **SMALLINT** — the service converts at the boundary.

### Access vs responsibility — two distinct semantics

| Concept | Function | Admin | Match logic |
|---------|----------|-------|-------------|
| **Access** (can view) | `canUserAccessDemand` | always **true** | any matching permission (network OR territory) |
| **Responsibility** (must process) | `isUserResponsibleForDemand` | always **false** | if demand has a network → only matching network perm ; else → any matching territory perm |

Territory holders (collectivité/ALEC) **see** demands in their area but only **process** the unaffected ones (triage). Once a network is affected, only its gestionnaire is responsible.

### Authorization helpers — the `ensure*` pattern

**Never** duplicate `if (ctx.user.role !== 'admin')` before a permission check. Use the centralized helpers in `demands/server/helpers.ts` (encapsulate admin bypass + permission load + `FORBIDDEN` throw):

| Helper | Use when |
|--------|----------|
| `ensureUserCanAccessDemand(ctx, demandId)` | load and return the demand after checking view access |
| `ensureUserCanProcessDemand(ctx, demandId)` | load and return the demand after checking responsibility and locks |

```ts
const demand = await ensureUserCanProcessDemand(ctx, demandId); // reuse the checked demand
```

Apply in the **service layer** (not routes) so every entry point is protected.

### ⚠️ Always read permissions through `ctx.getPermissions()`

`user_permissions` is the persistent source of truth, but during impersonation `ctx.getPermissions()` returns the JWT-stored impostured permissions instead.

- **Never** read `user_permissions` directly in SQL to compute per-user data exposed in API responses (e.g. an `is_responsible` flag, a "my demands" view) — bypasses impersonation, wrong results.
- For per-row permission-derived flags, compute in JS after fetching, using the already-loaded permissions array.
- SQL on `user_permissions` is fine for **aggregations across all users** (e.g. `access_counts`) — impersonation only affects the current user's view.

Rule: if the SQL filters by `user_id = $currentUser`, you're probably writing a bug.

### Permission-match predicates (style)

When looping over `Permission[]`, **extract named predicates** at module level rather than nesting `permissions.some(p => { if/if/if })`:

```ts
const matchesNetworkAffectation = (demand: DemandForAccess) => (p: Permission): boolean => /* … */;
const matchesTerritory = (demand: DemandForAccess) => (p: Permission): boolean => /* … */;
return permissions.some((p) => matchesNetworkAffectation(demand)(p) || matchesTerritory(demand)(p));
```

Pre-conditions (admin / role / validated) collapse into one guard line at the top.

### tRPC authorization — gate twice

- **Route level** = role gate (e.g. `demandAccessRoute` restricts to admin + gestionnaire/collectivite/alec).
- **Renewable heat** uses `renewableHeatAccessRoute`: only admins and CCRT accounts may access this workspace. Non-admins need a validated demand and matching territorial permissions; gestionnaire, collectivite and alec accounts are denied even with matching permissions. Enforce the role restriction on the page, tRPC routes and service filters. Shared permission queries use `permissionAccessRoute` for both permission-bearing role groups; connection-demand routes keep `demandAccessRoute`.
- **Service level** = resource ownership / responsibility gate (`ensureUserCan*` on the loaded resource).
- **Always do both.** Load the resource (throws `NOT_FOUND`) then `ensure*` (throws `FORBIDDEN`) before mutating.

Legacy `src/pages/api/` routes not yet migrated: wrap with `handleRouteErrors` from `@/server/helpers/server` (auth + error handling).

### Key rules

- Check permissions in the **service layer**, not just routes.
- Admin overrides all operations.
- Gestionnaires scoped to assigned networks ; collectivités/ALEC to their territory — both via `user_permissions`.
- Use `ctx.getPermissions()`, not `getUserPermissions(userId)` directly (impersonation support).
- **Never trust client-side role checks** — enforce server-side.
- Check resource ownership, not just "is logged in".

## Input validation

- Validate ALL external input with **Zod** (forms, API, URL params) at the entry point (tRPC route input, not deeper).
- Share Zod schemas between client (form) and server (tRPC input). Client-side validation alone is never enough.
- Sanitize user-generated content before rendering.

## Rate limiting

Every route is rate limited per client IP. The tiers live in one registry, `rateLimitPolicies` (`src/modules/security/server/rate-limit.ts`): a route picks a tier, it never writes its own numbers.

| Tier | Limit | Routes |
|------|-------|--------|
| `authentication` | 10 / 15 min (`businessRules.loginAttempts*`) | Sign-in and admin second factor (one counter for both), `/api/auth/register`, `auth.resetPassword`, `auth.changePassword` |
| `publicWrite` | 20 / 10 min (`businessRules.publicFormSubmissions*`) | Public routes that create data: demands (connection, renewable heat, commune without network), network change requests, contact-check answers, `/api/files/upload` |
| `heavyRead` | 100 / 10 min | Public tRPC reads that cost more than the others: map tools over a drawn area (`data.*`), `reseaux.getNetworkGeometry`, `reseaux.listNetworks` |
| `publicApiHeavy` | 2 / min | `/api/v1/networks` (full export with geometries) |
| `publicApi` | 60 / min | `/api/v1/eligibility`, partner API (`/api/v2/demands`, legacy `/api/v1/demands` and `/api/v1/users`), `/api/pac/*` simulation routes |
| `tracking` | 120 / min | Anonymous beacons: `conversionTracking.recordEvent`, `simulationTracking.*`, `/api/pac/events` |
| `default` | 600 / 10 min | Everything else, without declaring anything |

### Choosing the tier of a new route

Take the first question answered yes. The tier bounds what one IP can cost the server; it is chosen from who can call the route and what one call does, not from how often one screen calls it (the default is already sized for polled screens).

1. **Does it handle a credential** (sign-in, account creation, password or token)? → `authentication`.
2. **Is it public and does one call leave a trace** (row created, file stored, email sent, third-party API called)? → `publicWrite`. When each call sends an email to an address typed by the caller, set a stricter policy as a business rule, like `demandTracking.request`.
3. **Is it an anonymous beacon** fired several times per page? → `tracking`.
4. **Is it a REST route called by scripts** (`/api/v1`, partner API)? → `publicApi`, or `publicApiHeavy` when one call returns a whole dataset.
5. **Is it a public read whose cost is not small and bounded?** → `heavyRead`. Signs, any one is enough:
   - the caller sets the amount of work: a drawn geometry, a radius, no `LIMIT` (an autocomplete capped at a few rows is bounded: `default`);
   - the query scans or joins large tables (buildings, geometries) instead of reading a few rows by key;
   - the response is a file or a full list, not a page;
   - measured on production-sized data, it takes several hundred milliseconds: `pnpm bench sql <environment> --filter <text>` (commands.md).
6. **Otherwise**: `default`, with nothing to declare. This covers every authenticated route, even a heavy one: abusing it takes an account, which can be deactivated.

A rate limit does not make a slow query acceptable. Fix the query first (index, bounded input, pagination), then choose the tier from what one call still costs.

### Rules

- **The default is automatic on both sides**: the tRPC middleware for every procedure, `handleRouteErrors` for every REST route. A REST route that does not go through `handleRouteErrors` is not rate limited. Two handlers stay outside it: NextAuth, wrapped by `withLoginRateLimit` (only its sign-in requests are counted, session and CSRF reads are not), and the tRPC handler, limited per procedure by its middleware.
- **Declaring a tier**: tRPC `route.meta({ rateLimit: rateLimitPolicies.publicWrite })`, REST `handleRouteErrors(handler, { rateLimit: rateLimitPolicies.publicApi })`.
- **A public tRPC mutation always declares its tier** (it creates data or sends emails for anyone, the default is too wide): `src/modules/trpc/server/middlewares/rate-limit.integration.spec.ts` lists them and fails on a new one without a tier.
- **A policy specific to one route** only when it is a documented business rule: `demandTracking.request` (`businessRules.demandTrackingEmailsPerHour`).
- **Exemptions** (`rateLimit: false`): vector tiles (a map view loads hundreds of them) and `/api/health` (container probe), nothing else. No tRPC procedure is exempt (same spec).
- **One counter per route and per IP**, not per user: people behind one egress IP share it, and each tRPC procedure has its own, even inside a batch. The default is sized for screens polled every 5 s in several tabs; do not lower it for one screen, do not add a per-route override to raise it.
- **Limits of the mechanism**: counters are in memory, per process. They restart at each deployment and each web container counts on its own (N containers = N times the limit). The IP comes from `getClientIp` (`X-Real-IP` set by the ingress router).
- **Observing**: a refused tRPC call is logged `request failed` with `code: TOO_MANY_REQUESTS` and `url: trpc.<procedure>`, a refused REST call `rate limit error`; both reach Sentry. Read them before changing a threshold.

Implementation details: `src/modules/security/AGENTS.md`.

## Environment variables

- Server-only: no prefix (`DATABASE_URL`, `NEXTAUTH_SECRET`). Client-exposed: `NEXT_PUBLIC_` prefix.
- **Never put secrets in `NEXT_PUBLIC_` variables.** Validate required env vars at startup.
- `.env.example` committed (placeholders) ; `.env.local` gitignored (real dev values).

## Security headers

Configured in `next.config.ts`: CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, plus `helmet` middleware.

- CSP `script-src` is **hash-based**: no `'unsafe-inline'`, no nonce (most pages are static). Every inline script needs its sha256 listed in `next.config.ts`, with a comment saying what it is. Dead hashes must be removed.
- `experimental.turbopackSharedRuntime` is disabled for that reason: its inline bootstrap script changes on every build and would be blocked (breaks hydration site-wide).

## Vulnerability prevention

| Vulnerability | Prevention |
|--------------|-----------|
| XSS | React escapes by default. No `dangerouslySetInnerHTML` without sanitization. |
| SQL injection | Kysely parameterizes. Never concatenate user input into SQL. |
| CSRF | NextAuth CSRF protection. tRPC validates origin. |
| Auth bypass | Role checks in services, not just routes. Verify every request. |
| Secrets exposure | `.env.local` gitignored. Never log secrets. Never `NEXT_PUBLIC_` for secrets. |
| Insecure direct object ref | Always verify the user has access to the requested resource. |

## Event logging

Security-relevant events logged via the `events` module (login attempts, role changes, demand status changes, admin impersonation). Log with the contextualized logger (userId, action). **Never log PII** (passwords, tokens, personal data).
