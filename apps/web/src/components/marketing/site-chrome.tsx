import Link from 'next/link';
import { RugoLogo } from './logo';

const NAV = [
  { href: '/#how', label: 'How it works' },
  { href: '/#features', label: 'What Rugo does' },
  { href: '/#privacy', label: 'Your privacy' },
];

export function SiteHeader() {
  return (
    <header
      data-site-header
      className="sticky top-0 z-40 w-full border-b border-white/10 bg-night/60 px-gutter backdrop-blur-lg"
    >
      <div className="flex h-16 items-center justify-between gap-6 lg:h-20">
        <Link href="/" aria-label="Rugo home" className="rounded-md">
          <RugoLogo />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-8 text-sm text-white/75 lg:flex">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="rounded transition hover:text-white">
              {item.label}
            </Link>
          ))}
        </nav>
        <Link
          data-magnetic
          href="/#pilot"
          className="rounded-full bg-white px-4 py-2 text-sm font-medium text-night transition hover:bg-periwinkle"
        >
          About the pilot
        </Link>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative z-10 w-full border-t border-white/10 bg-night px-gutter py-12">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-3">
          <RugoLogo />
          <p className="text-sm text-white/60">Just ask Rugo.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-8 gap-y-3 text-sm text-white/70">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="rounded hover:text-white">
              {item.label}
            </Link>
          ))}
          <Link href="/privacy" className="rounded hover:text-white">
            Privacy notice
          </Link>
        </nav>
      </div>
      <p className="mt-10 text-xs text-white/45">© {new Date().getFullYear()} Rugo. Closed pilot in Pune.</p>
    </footer>
  );
}
