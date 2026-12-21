'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

const Paused = createContext<{ paused: boolean; toggle: () => void }>({ paused: false, toggle: () => undefined });

/** Whether the visitor paused the page's looping animations. */
export const useMotionPaused = () => useContext(Paused).paused;

/**
 * The public site's root: marks the page for proportional scaling (data-site) and carries the pause state, which
 * stops every CSS animation (data-motion) and the scripted ones (orb, typing).
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <Paused.Provider value={{ paused, toggle: () => setPaused((p) => !p) }}>
      <div data-motion={paused ? 'paused' : 'running'} className="contents">
        {children}
      </div>
    </Paused.Provider>
  );
}

/** Pause or play the page's animations (loops longer than five seconds must be stoppable). */
export function MotionToggle({ className }: { className?: string }) {
  const { paused, toggle } = useContext(Paused);
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={paused}
      className={cn(
        'glass inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs text-white/80 transition hover:text-white',
        className,
      )}
    >
      <span aria-hidden="true" className="text-[0.625rem]">
        {paused ? '▶' : '❚❚'}
      </span>
      {paused ? 'Play animation' : 'Pause animation'}
    </button>
  );
}
