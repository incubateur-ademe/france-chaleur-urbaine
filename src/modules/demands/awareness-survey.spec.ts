import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { awarenessSources, awarenessSurveyShape, formatAwarenessSurvey, getAwarenessSurveyColumns } from './awareness-survey';

const schema = z.object(awarenessSurveyShape);

describe('awareness survey', () => {
  it.each([
    { expected: { awareness_detail: null, awareness_source: null }, input: {} },
    { expected: { awareness_detail: null, awareness_source: null }, input: { awarenessDetail: 'Stale text', awarenessSource: '' } },
    {
      expected: { awareness_detail: null, awareness_source: 'Assistant IA' },
      input: { awarenessDetail: 'Stale text', awarenessSource: 'Assistant IA' },
    },
    {
      expected: { awareness_detail: 'Salon', awareness_source: 'Autre' },
      input: { awarenessDetail: '  Salon  ', awarenessSource: 'Autre' },
    },
    { expected: { awareness_detail: null, awareness_source: 'Autre' }, input: { awarenessSource: 'Autre' } },
  ])('normalizes $input', ({ input, expected }) => {
    expect(getAwarenessSurveyColumns(schema.parse(input))).toStrictEqual(expected);
  });

  it.each(awarenessSources)('accepts %s', (source) => {
    expect(schema.parse({ awarenessSource: source })).toStrictEqual({ awarenessSource: source });
  });

  it.each([{ awarenessSource: 'Unknown' }, { awarenessDetail: 'a'.repeat(501) }])('rejects invalid input %s', (input) => {
    expect(schema.safeParse(input).success).toStrictEqual(false);
  });

  it.each([
    [{ awareness_source: null }, ''],
    [{ awareness_detail: 'Stale text', awareness_source: 'Assistant IA' }, 'Assistant IA'],
    [{ awareness_detail: 'Salon', awareness_source: 'Autre' }, 'Autre · Salon'],
  ] as const)('formats %s for admin display and exports', (input, expected) => {
    expect(formatAwarenessSurvey(input)).toStrictEqual(expected);
  });
});
