import type { GetServerSidePropsContext, NextApiRequest, NextApiResponse } from 'next';
import type { Session } from 'next-auth';
import { createMocks } from 'node-mocks-http';
import { describe, expect, it, vi } from 'vitest';

import { groupOf } from '@/modules/demands/groups';
import { DEMANDE_STATUS } from '@/types/enum/DemandSatus';

vi.unmock('@/server/authentication');

const { mockNextAuthGetServerSession } = vi.hoisted(() => ({ mockNextAuthGetServerSession: vi.fn() }));
vi.mock('next-auth/next', () => ({ getServerSession: mockNextAuthGetServerSession }));
vi.mock('@/pages/api/auth/[...nextauth]', () => ({ nextAuthOptions: {} }));
vi.mock('@/components/dashboard/DashboardAdmin', () => ({ default: () => null }));
vi.mock('@/components/shared/page/SimplePage', () => ({ default: () => null }));
vi.mock('@/modules/auth/client/hooks', () => ({ useAuthentication: vi.fn() }));

const { getServerSideProps } = await import('@/pages/pro/tableau-de-bord');
const { req, res } = createMocks<NextApiRequest, NextApiResponse>();
const context = { query: {}, req, res, resolvedUrl: '/pro/tableau-de-bord' } satisfies GetServerSidePropsContext;

describe('Professional landing page', () => {
  it('groups the three terminal statuses without changing the existing status list', () => {
    expect(
      Object.values(DEMANDE_STATUS)
        .filter((status) => groupOf(status) === 'cloturees')
        .sort()
    ).toEqual([DEMANDE_STATUS.DONE, DEMANDE_STATUS.ABANDONNED, DEMANDE_STATUS.UNREALISABLE].sort());
    expect(groupOf(DEMANDE_STATUS.TO_PROCESS)).toBe('a-traiter');
    expect(groupOf(DEMANDE_STATUS.RECONTACTED)).toBe('en-cours');
  });
  it.each(['ccrt', 'gestionnaire', 'collectivite', 'alec', 'admin', 'professionnel'] as const)(
    'shows the dashboard for %s after login',
    async (role) => {
      const session: Session = {
        expires: '2099-01-01T00:00:00.000Z',
        user: { active: true, email: 'user@example.com', id: 'user-1', role },
      };
      mockNextAuthGetServerSession.mockResolvedValue(session);

      expect(await getServerSideProps(context)).toStrictEqual({ props: { session } });
    }
  );

  it('keeps the impersonated role on the dashboard', async () => {
    const session: Session = {
      expires: '2099-01-01T00:00:00.000Z',
      impersonating: true,
      user: { active: true, email: 'admin@example.com', id: 'admin-1', role: 'ccrt' },
    };
    mockNextAuthGetServerSession.mockResolvedValue(session);
    expect(await getServerSideProps(context)).toStrictEqual({ props: { session } });
  });
});
