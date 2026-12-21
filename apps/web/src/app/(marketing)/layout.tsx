import 'lenis/dist/lenis.css';
import type { ReactNode } from 'react';
import { Experience, ExperienceProvider } from '../../components/marketing/experience';
import { MotionProvider } from '../../components/marketing/motion';
import { SiteFooter, SiteHeader } from '../../components/marketing/site-chrome';
import './above-1920.css';

/**
 * The public site: full-width sections on Rugo's night-to-periwinkle backdrop, with the WebGL scene (fixed, between
 * the section backgrounds and their content) and the scroll choreography.
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <MotionProvider>
      <ExperienceProvider>
        <div data-site="marketing" className="min-h-dvh bg-night font-display text-white antialiased">
          <Experience />
          <SiteHeader />
          {children}
          <SiteFooter />
        </div>
      </ExperienceProvider>
    </MotionProvider>
  );
}
