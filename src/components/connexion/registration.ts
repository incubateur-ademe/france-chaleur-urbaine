import type { z } from 'zod';

import { zCredentialsSchema, zIdentitySchema } from '@/modules/users/constants';
export const zConsent = zCredentialsSchema.pick({ accept_cgu: true, optin_newsletter: true });
export const zPersonal = zCredentialsSchema.omit({ accept_cgu: true, optin_newsletter: true }).extend({
  first_name: zIdentitySchema.shape.first_name,
  last_name: zIdentitySchema.shape.last_name,
  phone: zIdentitySchema.shape.phone,
});
export type Personal = z.input<typeof zPersonal>;
export type Identity = z.input<typeof zIdentitySchema>;
export type Consent = z.input<typeof zConsent>;
export type Step = 1 | 2 | 3 | 4 | 5;
