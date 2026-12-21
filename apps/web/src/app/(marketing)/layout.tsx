import type { ReactNode } from 'react';
import { MotionProvider } from '../../components/marketing/motion';
import { SiteFooter, SiteHeader } from '../../components/marketing/site-chrome';
import './above-1920.css';

/** The public site: full-width sections on Rugo's night-to-periwinkle backdrop. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <MotionProvider>
      <div data-site="marketing" className="min-h-dvh bg-night font-display text-white antialiased">
        <SiteHeader />
        {children}
        <SiteFooter />
      </div>
    </MotionProvider>
  );
}
