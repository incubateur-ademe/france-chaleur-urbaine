import { describe, expect, it } from 'vitest';

import type { TestCase } from '@/tests/trpc-helpers';

import { formatFileSize, formatFrenchSpacing } from './strings';

const nbsp = ' ';

describe('formatFrenchSpacing', () => {
  const cases: TestCase<string, string>[] = [
    { expectedOutput: `Destinataires${nbsp}: tous`, input: 'Destinataires : tous', label: 'before a colon' },
    {
      expectedOutput: `Êtes-vous sûr${nbsp}? Oui${nbsp}!`,
      input: 'Êtes-vous sûr ? Oui !',
      label: 'before a question and an exclamation mark',
    },
    { expectedOutput: `un réseau${nbsp}; un autre`, input: 'un réseau ; un autre', label: 'before a semicolon' },
    { expectedOutput: `le bouton «${nbsp}Valider${nbsp}»`, input: 'le bouton « Valider »', label: 'inside guillemets' },
    {
      expectedOutput: `67${nbsp}% à 200${nbsp}m, 30${nbsp}kW/logement`,
      input: '67 % à 200 m, 30 kW/logement',
      label: 'between a number and its unit',
    },
    { expectedOutput: '5 mètres, 3 maisons, 10:30', input: '5 mètres, 3 maisons, 10:30', label: 'no unit, no change' },
  ];

  it.each(cases)('$label', ({ input, expectedOutput }) => {
    expect(formatFrenchSpacing(input)).toStrictEqual(expectedOutput);
  });
});

describe('formatFileSize', () => {
  const cases: TestCase<number, string>[] = [
    { expectedOutput: '0 o', input: 0, label: 'empty file' },
    { expectedOutput: '512 o', input: 512, label: 'below one kilobyte' },
    { expectedOutput: '1 Ko', input: 1024, label: 'exactly one kilobyte' },
    { expectedOutput: '340 Ko', input: 348_160, label: 'kilobytes are rounded' },
    { expectedOutput: '1 Mo', input: 1024 * 1024, label: 'exactly one megabyte' },
    { expectedOutput: '2,5 Mo', input: 2.5 * 1024 * 1024, label: 'megabytes keep one decimal' },
    { expectedOutput: '50 Mo', input: 50 * 1024 * 1024, label: 'whole megabytes have no decimal' },
  ];

  it.each(cases)('$label', ({ input, expectedOutput }) => {
    expect(formatFileSize(input)).toStrictEqual(expectedOutput);
  });
});
