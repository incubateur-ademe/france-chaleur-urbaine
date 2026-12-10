import posthog from 'posthog-js';
import { useEffect, useRef, useState } from 'react';

import { useConsent } from '@/components/ConsentBanner';
import { trackPostHogEvent } from '@/modules/analytics/client';

import type { HomeFormMode } from '../constants';

export const HOME_DEFAULT_MODE_FLAG = 'home-default-mode';

type UseHomeDefaultModeParams = { eligible: boolean };

/** Applies the consented PostHog assignment once, without changing a form the visitor has started using. */
export function useHomeDefaultMode({ eligible }: UseHomeDefaultModeParams) {
  const { finalityConsent } = useConsent();
  const [defaultMode, setDefaultMode] = useState<HomeFormMode>('raccordement');
  const hasInteracted = useRef(false);
  const hasExposure = useRef(false);

  useEffect(() => {
    if (!eligible || !finalityConsent?.posthog || hasExposure.current) {
      return;
    }
    let active = true;
    const applyAssignment = () => {
      // Consent effects must finish before reading flags or recording an exposure.
      queueMicrotask(() => {
        if (!active || hasInteracted.current || hasExposure.current || posthog.has_opted_out_capturing()) {
          return;
        }
        const variant = posthog.getFeatureFlag(HOME_DEFAULT_MODE_FLAG, { send_event: false });
        if (variant !== 'control' && variant !== 'test') {
          return;
        }
        const mode = variant === 'test' ? 'comparateur' : 'raccordement';
        hasExposure.current = true;
        setDefaultMode(mode);
        posthog.register({ home_default_mode_variant: variant });
        posthog.getFeatureFlag(HOME_DEFAULT_MODE_FLAG);
        trackPostHogEvent('home:experiment_viewed', { default_mode: mode, home_default_mode_variant: variant });
      });
    };
    const unsubscribe = posthog.onFeatureFlags(applyAssignment);
    applyAssignment();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [eligible, finalityConsent?.posthog]);

  return {
    defaultMode,
    markInteracted: () => {
      hasInteracted.current = true;
    },
  };
}
