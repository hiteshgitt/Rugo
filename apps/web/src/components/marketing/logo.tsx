import { cn } from '../../lib/cn';

/** The Rugo mark (docs/brand): #8A96FF shape, orange dot. */
export function RugoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="8 0 336 341" className={cn('h-8 w-auto', className)} aria-hidden="true">
      <path
        fill="#8A96FF"
        d="M66 0 H251 C301 0 342 41 342 91 C342 141 301 182 251 182 C225 182 204 171 188 151 L91 31 C78 15 58 13 44 26 C30 39 32 59 48 72 L165 161 C180 173 190 192 190 213 V250 C190 300 149 341 99 341 C49 341 8 300 8 250 V66 C8 30 30 0 66 0 Z"
      />
      <circle cx="278" cy="275" r="66" fill="#FF4B2B" />
    </svg>
  );
}

export function RugoLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <RugoMark className="h-7" />
      <span className="font-[Arial,Helvetica,sans-serif] text-xl font-bold tracking-[0.02em]">RUGO</span>
    </span>
  );
}
