import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHomeDefaultMode } from './useHomeDefaultMode';

const mocks = vi.hoisted(() => ({
  consent: true,
  onFlags: vi.fn(),
  optedOut: false,
  register: vi.fn(),
  track: vi.fn(),
  unsubscribe: vi.fn(),
  variant: 'test' as string | boolean | undefined,
}));
vi.mock('@/components/ConsentBanner', () => ({ useConsent: () => ({ finalityConsent: { posthog: mocks.consent } }) }));
vi.mock('@/modules/analytics/client', () => ({ trackPostHogEvent: mocks.track }));
vi.mock('posthog-js', () => ({
  default: {
    getFeatureFlag: () => mocks.variant,
    has_opted_out_capturing: () => mocks.optedOut,
    onFeatureFlags: mocks.onFlags,
    register: mocks.register,
  },
}));

let flagsChanged: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.consent = true;
  mocks.optedOut = false;
  mocks.variant = 'test';
  mocks.onFlags.mockImplementation((callback: () => void) => {
    flagsChanged = callback;
    return mocks.unsubscribe;
  });
});

describe('home default mode assignment', () => {
  it.each([
    ['control', 'raccordement'],
    ['test', 'comparateur'],
  ] as const)('exposes %s once and keeps its assignment after flag refresh', async (variant, mode) => {
    mocks.variant = variant;
    const { result, unmount } = renderHook(() => useHomeDefaultMode({ eligible: true }));
    await waitFor(() =>
      expect(mocks.track).toHaveBeenCalledExactlyOnceWith('home:experiment_viewed', {
        default_mode: mode,
        home_default_mode_variant: variant,
      })
    );
    expect(result.current.defaultMode).toStrictEqual(mode);
    expect(mocks.register).toHaveBeenCalledExactlyOnceWith({ home_default_mode_variant: variant });
    mocks.variant = variant === 'test' ? 'control' : 'test';
    await act(async () => flagsChanged());
    expect(result.current.defaultMode).toStrictEqual(mode);
    expect(mocks.track).toHaveBeenCalledTimes(1);
    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, false, true, 'unknown'])('falls back without an exposure for flag value %s', async (variant) => {
    mocks.variant = variant;
    const { result } = renderHook(() => useHomeDefaultMode({ eligible: true }));
    await act(async () => {});
    expect(result.current.defaultMode).toStrictEqual('raccordement');
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('applies a delayed assignment before interaction', async () => {
    mocks.variant = undefined;
    const { result } = renderHook(() => useHomeDefaultMode({ eligible: true }));
    await act(async () => {});
    mocks.variant = 'test';
    await act(async () => flagsChanged());
    expect(result.current.defaultMode).toStrictEqual('comparateur');
    expect(mocks.track).toHaveBeenCalledTimes(1);
  });

  it('ignores a delayed assignment after the visitor interacts', async () => {
    mocks.variant = undefined;
    const { result } = renderHook(() => useHomeDefaultMode({ eligible: true }));
    await act(async () => {});
    act(() => result.current.markInteracted());
    mocks.variant = 'test';
    await act(async () => flagsChanged());
    expect(result.current.defaultMode).toStrictEqual('raccordement');
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('does not subscribe without consent or for explicit modes and iframe handoffs', async () => {
    mocks.consent = false;
    const { rerender } = renderHook(({ eligible }) => useHomeDefaultMode({ eligible }), { initialProps: { eligible: true } });
    await act(async () => {});
    expect(mocks.onFlags).not.toHaveBeenCalled();
    mocks.consent = true;
    rerender({ eligible: false });
    await act(async () => {});
    expect(mocks.onFlags).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it('does not capture while the SDK is still opted out and ignores callbacks after unmount', async () => {
    mocks.optedOut = true;
    const { unmount } = renderHook(() => useHomeDefaultMode({ eligible: true }));
    await act(async () => {});
    expect(mocks.track).not.toHaveBeenCalled();
    unmount();
    mocks.optedOut = false;
    await act(async () => flagsChanged());
    expect(mocks.track).not.toHaveBeenCalled();
  });
});
