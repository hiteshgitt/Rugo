'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { cn } from '../../lib/cn';
import { useMotionPaused } from './motion';
import { PROMPTS, type Prompt } from './prompts';

/* Bar heights and delays, written out so Tailwind sees each class. */
const BARS = [
  'h-3 [animation-delay:-0.1s]',
  'h-5 [animation-delay:-0.5s]',
  'h-7 [animation-delay:-0.3s]',
  'h-4 [animation-delay:-0.8s]',
  'h-6 [animation-delay:-0.2s]',
  'h-8 [animation-delay:-0.6s]',
  'h-5 [animation-delay:-0.9s]',
  'h-3 [animation-delay:-0.4s]',
  'h-6 [animation-delay:-0.7s]',
  'h-4 [animation-delay:0s]',
];

function Wave({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('flex items-center gap-[0.1875rem]', className)}>
      {[...BARS, ...BARS.slice(0, 6)].map((b, i) => (
        <span key={i} className={cn('w-[0.1875rem] rounded-full bg-deep/50 motion-safe:animate-wave', b)} />
      ))}
    </span>
  );
}

const REDUCE = '(prefers-reduced-motion: reduce)';
const prefersReducedMotion = () => window.matchMedia(REDUCE).matches;
const watchReducedMotion = (onChange: () => void) => {
  const query = window.matchMedia(REDUCE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Types each example request, holds it, then moves to the next. Static for reduced motion or when paused. */
function useTyped(prompts: Prompt[], paused: boolean) {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(prompts[0]?.text.length ?? 0);
  const reduce = useSyncExternalStore(watchReducedMotion, prefersReducedMotion, () => true);
  const text = prompts[index]?.text ?? '';
  useEffect(() => {
    if (reduce || paused) return;
    const done = shown >= Array.from(text).length;
    const timer = setTimeout(
      () => {
        if (!done) setShown((n) => n + 1);
        else {
          setIndex((i) => (i + 1) % prompts.length);
          setShown(0);
        }
      },
      done ? 2600 : 45,
    );
    return () => clearTimeout(timer);
  }, [shown, text, reduce, paused, prompts.length]);
  const chars = Array.from(text);
  return { prompt: prompts[index] ?? prompts[0], typed: chars.slice(0, Math.min(shown, chars.length)).join('') };
}

/** Rugo's voice bar: what someone is asking, a microphone and their voice level. */
export function VoicePill({ className, prompts = PROMPTS }: { className?: string; prompts?: Prompt[] }) {
  const paused = useMotionPaused();
  const { prompt, typed } = useTyped(prompts, paused);
  return (
    <figure className={cn('flex w-full flex-col items-center gap-5', className)}>
      <figcaption className="flex min-h-[4.5rem] w-full flex-col items-center gap-2 text-center">
        <span className="glass rounded-full px-3 py-1 text-xs text-white/80">{prompt?.language}</span>
        <span lang={prompt?.lang} className="text-lg text-white/90 lg:text-xl">
          “{typed}
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.15em] bg-white/80 motion-safe:animate-caret"
          />
          ”
        </span>
      </figcaption>
      <div className="relative w-full max-w-[30rem]">
        <div className="glass-strong flex h-16 items-center justify-between rounded-full px-6">
          <Wave />
          <span className="w-16" />
          <Wave />
        </div>
        <span className="absolute top-1/2 left-1/2 grid size-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-gradient-to-b from-white to-[#dfe3ff] shadow-[0_0_2.5rem_0.5rem_rgba(138,150,255,0.55)]">
          <svg viewBox="0 0 24 24" className="h-8 w-8 text-deep" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.91V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.59a6 6 0 0 0 5-5.91Z"
            />
          </svg>
        </span>
      </div>
      <span className="sr-only">Example of a request spoken to Rugo.</span>
    </figure>
  );
}
