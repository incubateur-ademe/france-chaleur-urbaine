import { render, screen } from '@testing-library/react';
import { SessionProvider } from 'next-auth/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { expect, test } from 'vitest';

import Home from '../pages/index';

test('Page renders successfully', () => {
  render(
    <NuqsTestingAdapter>
      <SessionProvider session={null}>
        <Home />
      </SessionProvider>
    </NuqsTestingAdapter>
  );

  expect(screen.getByRole('heading', { level: 1, name: /Le chauffage écologique, à prix maîtrisé/ })).toBeInTheDocument();
});
