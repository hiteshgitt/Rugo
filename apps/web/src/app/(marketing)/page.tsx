import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { HeroOrb } from '../../components/marketing/hero-orb';
import { MotionToggle } from '../../components/marketing/motion';
import { Streaks } from '../../components/marketing/streaks';
import { ExampleResults, SourcesBeam } from '../../components/marketing/visuals';
import { STEP_PROMPTS } from '../../components/marketing/prompts';
import { VoicePill } from '../../components/marketing/voice-pill';
import { cn } from '../../lib/cn';

export const metadata: Metadata = {
  title: { absolute: 'Rugo — Just ask Rugo' },
  description:
    'Say what you need in Marathi, Hindi or English. Rugo finds who can help near you, compares prices and keeps track of it for you.',
};

/** One step of "How it works": the line and its dot on the left, words, then the picture. */
function Step({
  index,
  label,
  title,
  children,
  visual,
}: {
  index: string;
  label: string;
  title: string;
  children: ReactNode;
  visual: ReactNode;
}) {
  return (
    <li className="relative grid grid-cols-1 items-center gap-10 py-section pl-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-20 lg:pl-16">
      <span
        aria-hidden="true"
        className="absolute top-1/2 left-0 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_1rem_0.25rem_rgba(138,150,255,0.9)]"
      />
      <div className="flex max-w-xl flex-col gap-4">
        <p className="eyebrow">
          {index} · {label}
        </p>
        <h3 className="text-display font-semibold">{title}</h3>
        <div className="text-lead text-white/75">{children}</div>
      </div>
      <div className="flex justify-center">{visual}</div>
    </li>
  );
}

const FEATURES = [
  {
    title: 'Find help nearby',
    body: 'Businesses near you from Google, with their rating, whether they are open now, a call button and directions.',
  },
  {
    title: 'Compare prices',
    body: 'Online prices side by side with prices shops near you have quoted to Rugo, so you see what you would really pay.',
  },
  {
    title: 'Ask the shop for you',
    body: 'Have a question for a shop? A person at Rugo calls them and the answer comes to your app. Your number is never shared.',
  },
  {
    title: 'AC repair, arranged',
    body: 'In the pilot, Rugo finds a technician for your AC, gets the quote to you to approve, and follows it through.',
  },
  {
    title: 'Picks up where you left off',
    body: 'If a call drops, call again. Rugo remembers what you were looking for and what it had found.',
  },
  {
    title: 'Everything in one place',
    body: 'Your requests, answers from shops and updates, together in the Rugo app.',
  },
];

const PRIVACY = [
  'Rugo never asks for an OTP, UPI PIN, card PIN or password.',
  'Rugo does not record calls. What you tell Rugo is kept as text for 30 days after the conversation, then deleted.',
  'See, download or delete your data at any time from My details in the app.',
  'Rugo does not sell your data.',
];

function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('relative w-full scroll-mt-20 overflow-hidden px-gutter', className)}>
      {children}
    </section>
  );
}

export default function HomePage() {
  return (
    <main>
      {/* Hero */}
      <Section className="bg-gradient-to-b from-night via-deep to-violet pt-12 pb-section lg:pt-20">
        <Streaks />
        <div className="relative grid grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16">
          <div className="flex flex-col gap-6">
            <p className="eyebrow">Voice-first help for everyday life in India</p>
            <h1 className="text-hero font-semibold">Just ask Rugo.</h1>
            <p className="max-w-xl text-lead text-white/80">
              Say what you need in Marathi, Hindi or English. Rugo finds who can help near you, compares prices and
              keeps track of it all, so you don&rsquo;t have to.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href="#how"
                className="rounded-full bg-white px-6 py-3 font-medium text-night transition hover:bg-periwinkle"
              >
                See how it works
              </a>
              <a href="#pilot" className="glass rounded-full px-6 py-3 font-medium transition hover:bg-white/20">
                About the pilot
              </a>
            </div>
            <p className="text-sm text-white/60">Closed pilot in Pune · Android app coming soon</p>
          </div>
          <div className="flex flex-col items-center gap-2">
            <div className="w-[16rem] sm:w-[20rem] lg:w-[24rem] motion-safe:animate-float">
              <HeroOrb />
            </div>
            <VoicePill />
          </div>
        </div>
        <div className="relative mt-10 flex justify-end">
          <MotionToggle />
        </div>
      </Section>

      {/* How it works */}
      <Section id="how" className="bg-gradient-to-b from-violet via-deep to-night py-section">
        <div className="flex max-w-2xl flex-col gap-4">
          <p className="eyebrow">How it works</p>
          <h2 className="text-display font-semibold">One conversation. Rugo does the running around.</h2>
        </div>
        <ol className="relative mt-6 border-l border-white/20">
          <Step
            index="01"
            label="You ask"
            title="Talk, the way you would to a friend"
            visual={<VoicePill className="max-w-[34rem]" prompts={STEP_PROMPTS} />}
          >
            <p>
              Tap Talk in the Rugo app and say what you need in Marathi, Hindi or English. Rugo answers in the language
              you use.
            </p>
          </Step>
          <Step
            index="02"
            label="Rugo looks"
            title="It checks what is really out there"
            visual={<SourcesBeam className="max-w-[34rem]" />}
          >
            <p>
              Rugo searches businesses near you, checks online prices, and adds what shops near you have quoted to Rugo.
              It never makes up a price, a rating or an opening time.
            </p>
          </Step>
          <Step
            index="03"
            label="You decide"
            title="Clear options, then action"
            visual={<ExampleResults className="max-w-[34rem]" />}
          >
            <p>
              See the best two or three side by side. Ask Rugo to check with a shop for you, or have an AC repair
              arranged. Nothing happens without your OK.
            </p>
          </Step>
        </ol>
      </Section>

      {/* What Rugo does */}
      <Section id="features" className="bg-night py-section">
        <div className="flex max-w-2xl flex-col gap-4">
          <p className="eyebrow">What Rugo does today</p>
          <h2 className="text-display font-semibold">Small jobs, done properly.</h2>
        </div>
        <ul className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {FEATURES.map((f, i) => (
            <li
              key={f.title}
              className="glass flex flex-col gap-3 rounded-3xl p-panel transition hover:border-periwinkle/60"
            >
              <span className="text-sm font-medium text-periwinkle">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="text-xl font-semibold">{f.title}</h3>
              <p className="text-white/70">{f.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      {/* Languages */}
      <Section className="bg-gradient-to-b from-night to-deep py-section">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex max-w-xl flex-col gap-4">
            <p className="eyebrow">Your language</p>
            <h2 className="text-display font-semibold">Speak the way you speak.</h2>
            <p className="text-lead text-white/75">
              Rugo listens and replies in Marathi, Hindi or English, whichever you use. The app speaks your language
              too.
            </p>
          </div>
          <ul className="flex flex-wrap gap-4 lg:justify-end" aria-label="Languages Rugo speaks">
            {[
              { label: 'मराठी', lang: 'mr' },
              { label: 'हिंदी', lang: 'hi' },
              { label: 'English', lang: 'en' },
            ].map((l) => (
              <li key={l.label} lang={l.lang} className="pill-light rounded-full px-8 py-4 text-2xl font-semibold">
                {l.label}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Privacy */}
      <Section id="privacy" className="bg-deep py-section">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-20">
          <div className="flex max-w-xl flex-col gap-4">
            <p className="eyebrow">Your privacy</p>
            <h2 className="text-display font-semibold">Your details stay yours.</h2>
            <Link href="/privacy" className="w-fit rounded text-periwinkle underline-offset-4 hover:underline">
              Read the privacy notice (draft) →
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {PRIVACY.map((p) => (
              <li key={p} className="glass flex gap-4 rounded-2xl px-5 py-4 text-white/85">
                <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-ember" />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Pilot */}
      <Section id="pilot" className="bg-gradient-to-b from-deep via-violet to-periwinkle py-section">
        <Streaks className="opacity-60" />
        <div className="relative flex flex-col items-center gap-6 text-center">
          <p className="eyebrow text-white/85">Where Rugo is today</p>
          <h2 className="max-w-3xl text-display font-semibold">Rugo is in a closed pilot in Pune.</h2>
          <p className="max-w-2xl text-lead text-white/85">
            Rugo is not taking requests from the public yet. We are starting with a small group, so every request gets
            proper care. The Android app and the Rugo phone line will open to more people after the pilot.
          </p>
        </div>
      </Section>
    </main>
  );
}
