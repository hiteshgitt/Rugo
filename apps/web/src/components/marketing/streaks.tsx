import { cn } from '../../lib/cn';

/* Fixed positions, written out so Tailwind sees every class. Thin lines of light falling through the dark, as in
   the brand film; decorative only. Still (not falling) for visitors who ask for reduced motion. */
const STREAKS = [
  'left-[6%] top-[8%] h-24 [animation-delay:-1s] [animation-duration:8s]',
  'left-[14%] top-[30%] h-16 [animation-delay:-4s]',
  'left-[23%] top-[4%] h-32 [animation-delay:-2.5s] [animation-duration:9s]',
  'left-[37%] top-[18%] h-20 [animation-delay:-6s]',
  'left-[48%] top-[2%] h-40 [animation-delay:-3s] [animation-duration:10s]',
  'left-[58%] top-[26%] h-16 [animation-delay:-0.5s]',
  'left-[67%] top-[6%] h-28 [animation-delay:-5s] [animation-duration:8.5s]',
  'left-[76%] top-[20%] h-20 [animation-delay:-2s]',
  'left-[85%] top-[3%] h-36 [animation-delay:-4.5s] [animation-duration:9.5s]',
  'left-[93%] top-[24%] h-16 [animation-delay:-1.5s]',
];

export function Streaks({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 hidden overflow-hidden lg:block', className)}
    >
      {STREAKS.map((s) => (
        <span
          key={s}
          className={cn(
            'absolute w-px bg-gradient-to-b from-transparent via-white/70 to-white motion-safe:animate-streak',
            "after:absolute after:-bottom-0.5 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full after:bg-white after:shadow-[0_0_0.5rem_0.125rem_rgba(255,255,255,0.8)] after:content-['']",
            s,
          )}
        />
      ))}
    </div>
  );
}
