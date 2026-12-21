import { cn } from '../../lib/cn';

const SOURCES = [
  { title: 'Businesses near you', note: 'from Google' },
  { title: 'Online prices', note: 'from online stores' },
  { title: 'Shop quotes', note: 'from shops near you' },
  { title: 'Your requests', note: 'what you asked before' },
];

/** Step 2: a beam from Rugo down to the places it looks, the way the brand film draws it. */
export function SourcesBeam({ className }: { className?: string }) {
  return (
    <div className={cn('relative flex w-full flex-col items-center', className)}>
      <div className="pill-light z-10 rounded-full px-12 py-4 font-[Arial,Helvetica,sans-serif] text-2xl font-bold">
        RUGO
      </div>
      <div aria-hidden="true" className="relative h-24 w-px lg:h-32">
        <span className="absolute inset-0 w-px bg-gradient-to-b from-white via-periwinkle to-transparent motion-safe:animate-beam" />
        <span className="absolute top-0 left-1/2 h-full w-6 -translate-x-1/2 bg-gradient-to-b from-white/40 to-transparent blur-md motion-safe:animate-beam" />
      </div>
      <ul className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {SOURCES.map((s) => (
          <li key={s.title} className="glass rounded-2xl px-5 py-4">
            <p className="font-medium">{s.title}</p>
            <p className="text-sm text-white/65">{s.note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

const OPTIONS = [
  { name: 'Shree Cooling Services', facts: '4.6 ★ · Open now · 1.2 km', quote: 'Visit ₹350' },
  { name: 'Kothrud AC Care', facts: '4.4 ★ · Open now · 2.0 km', quote: 'Visit ₹300' },
];

/** Step 3: options side by side. Made-up businesses, marked as an example. */
export function ExampleResults({ className }: { className?: string }) {
  return (
    <div className={cn('pill-light w-full rounded-3xl p-panel', className)}>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-medium text-deep/80">AC repair near Kothrud</p>
        <span className="rounded-full bg-deep/10 px-2.5 py-0.5 text-xs font-medium text-deep/80">Example</span>
      </div>
      <ul className="mt-5 flex flex-col gap-3">
        {OPTIONS.map((o) => (
          <li key={o.name} className="flex items-center justify-between gap-4 rounded-2xl bg-[#eef0ff] px-4 py-3">
            <span className="min-w-0">
              <span className="block font-semibold">{o.name}</span>
              <span className="block text-sm text-deep/75">{o.facts}</span>
            </span>
            <span className="shrink-0 text-sm font-semibold">{o.quote}</span>
          </li>
        ))}
      </ul>
      <div className="mt-5 grid grid-cols-2 gap-3 text-sm font-medium">
        <span className="rounded-full bg-deep px-4 py-2.5 text-center text-white">Book a visit</span>
        <span className="rounded-full border border-deep/25 px-4 py-2.5 text-center">Ask the shop</span>
      </div>
      <p className="mt-4 text-xs text-deep/75">Nothing is booked until you say yes.</p>
    </div>
  );
}
