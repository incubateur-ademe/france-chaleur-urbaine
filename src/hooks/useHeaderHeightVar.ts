import { useEffect } from 'react';

/**
 * Measures the combined height of the page header and maintenance notice and exposes it as
 * the `--header-height` CSS variable on `<html>`. Lets full-screen content be
 * sized without hardcoded pixels: `h-[calc(100dvh_-_var(--header-height,57px))]`.
 *
 * Updates automatically on any height change (viewport resize, breakpoint,
 * fonts, fullscreen mode). Call once where the header is mounted (SimplePage).
 */
export function useHeaderHeightVar() {
  useEffect(() => {
    const header = document.getElementById('main-header');
    if (!header) {
      return;
    }
    const maintenanceNotice = document.getElementById('maintenance-notice');
    const setVar = () => {
      const height = header.getBoundingClientRect().height + (maintenanceNotice?.getBoundingClientRect().height ?? 0);
      document.documentElement.style.setProperty('--header-height', `${height}px`);
    };
    setVar();
    const observer = new ResizeObserver(setVar);
    observer.observe(header);
    if (maintenanceNotice) {
      observer.observe(maintenanceNotice);
    }
    return () => observer.disconnect();
  }, []);
}
