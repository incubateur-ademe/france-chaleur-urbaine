import { z } from 'zod';

export const awarenessSources = [
  'Moteur de recherche',
  'Assistant IA',
  'Services municipaux',
  'Article',
  'Conseiller France Rénov’',
  'Publicité en ligne',
  'Syndic',
  'Newsletter',
  'Bouche à oreille',
  'Autre',
] as const;

export const awarenessSurveyShape = {
  awarenessDetail: z.string().trim().max(500, 'Veuillez limiter votre réponse à 500 caractères').optional(),
  awarenessSource: z.enum(awarenessSources).or(z.literal('')).optional(),
};

/** Discards hidden free text and stores an unanswered survey as null. */
export const getAwarenessSurveyColumns = (input: z.infer<z.ZodObject<typeof awarenessSurveyShape>>) => ({
  awareness_detail: input.awarenessSource === 'Autre' ? input.awarenessDetail || null : null,
  awareness_source: input.awarenessSource || null,
});

export const formatAwarenessSurvey = (demand: { awareness_source?: string | null; awareness_detail?: string | null }) =>
  [demand.awareness_source, demand.awareness_source === 'Autre' ? demand.awareness_detail : null].filter(Boolean).join(' · ');
