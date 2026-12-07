import { type ReactNode, useEffect, useRef, useState } from 'react';

import Button from '@/components/ui/Button';
import cx from '@/utils/cx';

type FullscreenFigureProps = {
  children: ReactNode;
};

/**
 * Wraps a diagram of the documentation with a button that opens it in full screen (browser Fullscreen API),
 * where it is centred, gets the whole screen and scrolls when it is still too large.
 */
export function FullscreenFigure({ children }: FullscreenFigureProps) {
  const figureRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // follows the browser: full screen is also left with Escape
  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(document.fullscreenElement === figureRef.current);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  return (
    <div ref={figureRef} className={cx('my-6', isFullscreen && 'flex flex-col overflow-auto bg-(--background-default-grey) p-8')}>
      <div className="flex justify-end">
        <Button
          size="small"
          priority="tertiary no outline"
          iconId={isFullscreen ? 'fr-icon-close-line' : 'fr-icon-fullscreen-line'}
          onClick={() => void (isFullscreen ? document.exitFullscreen() : figureRef.current?.requestFullscreen())}
        >
          {isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
        </Button>
      </div>
      {/* `m-auto` centres the diagram on both axes and keeps it reachable by scrolling when it overflows */}
      <div className={cx(isFullscreen && 'm-auto max-w-full')}>{children}</div>
    </div>
  );
}
