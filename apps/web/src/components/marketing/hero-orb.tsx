'use client';

import { useEffect, useRef, useState } from 'react';
import { OrbCanvas } from '../orb-canvas';
import { useMotionPaused } from './motion';

/** Rugo's orb (as in Talk to Rugo), breathing gently; sized to its box so it scales with the page. */
export function HeroOrb() {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const paused = useMotionPaused();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize(Math.round(entry?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [level] = useState(() => () => 0.25 + 0.2 * Math.sin(performance.now() / 900));
  return (
    <div ref={box} className="aspect-square w-full">
      {size > 0 ? <OrbCanvas size={size} level={level} paused={paused} /> : null}
    </div>
  );
}
