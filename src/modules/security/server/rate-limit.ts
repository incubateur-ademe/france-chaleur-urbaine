import { ipKeyGenerator, MemoryStore, rateLimit } from 'express-rate-limit';

import { businessRules } from '@/modules/app/business-rules';
import { getClientIp } from '@/server/helpers/request-ip';

export const rateLimitError = new Error('Trop de requêtes, veuillez réessayer plus tard.'); // 429, message shown to the user

export type RateLimitPolicy = {
  /** Requests accepted per IP during the window. */
  limit: number;
  windowMs: number;
  /** Replaces the generic message of the tRPC error. */
  message?: string;
};

const MINUTE = 60 * 1000;

/**
 * The rate limit tiers of the project, from the most sensitive routes to the default one. Every route takes one of
 * them: which tier applies to which route is described in the `AGENTS.md` of this module.
 */
export const rateLimitPolicies = {
  /** Sign-in, registration, password reset: brute force and account enumeration. */
  authentication: {
    limit: businessRules.loginAttemptsLimit.value,
    windowMs: businessRules.loginAttemptsWindowMinutes.value * MINUTE,
  },
  /** Everything else: wide enough for polled screens opened in several tabs behind one IP. */
  default: { limit: 600, windowMs: 10 * MINUTE },
  /** Public reads that cost more than the others: spatial computations, exports, full lists. */
  heavyRead: { limit: 100, windowMs: 10 * MINUTE },
  /** Public and partner REST API, called by scripts. */
  publicApi: { limit: 60, windowMs: MINUTE },
  /** Public API routes that are expensive to compute or to transfer (full exports). */
  publicApiHeavy: { limit: 2, windowMs: MINUTE },
  /** Public routes that create data: forms, uploads. */
  publicWrite: {
    limit: businessRules.publicFormSubmissionsLimit.value,
    windowMs: businessRules.publicFormSubmissionsWindowMinutes.value * MINUTE,
  },
  /** Anonymous tracking beacons: several per page view. */
  tracking: { limit: 120, windowMs: MINUTE },
} as const satisfies Record<string, RateLimitPolicy>;

// Each limiter owns its store: a `MemoryStore` holds a single window, shared between limiters the last one created sets the window of all.
const stores = new Set<MemoryStore>();

/**
 * Creates a per-IP rate limiter (`express-rate-limit`) with its own counters. Create it once per route, at module
 * level: a limiter created on each request would start from zero every time.
 */
export function createRateLimiter(policy: RateLimitPolicy) {
  const store = new MemoryStore();
  stores.add(store);
  return rateLimit({
    handler: (_req, _res, next) => {
      next(rateLimitError);
    },
    keyGenerator: (req) => ipKeyGenerator(getClientIp(req) ?? ''),
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    limit: policy.limit,
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    store,
    windowMs: policy.windowMs,
  });
}

/** Empties the counters of every limiter. Tests only: the callers of a test all share one IP. */
export const resetRateLimits = () => Promise.all([...stores].map((store) => store.resetAll()));
