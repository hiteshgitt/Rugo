import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { OrbSlot } from '../../components/marketing/experience';
import { MotionToggle } from '../../components/marketing/motion';
import { STEP_PROMPTS } from '../../components/marketing/prompts';
import { ExampleResults, SourcesBeam } from '../../components/marketing/visuals';
import { VoicePill } from '../../components/marketing/voice-pill';
import { cn } from '../../lib/cn';

export const metadata: Metadata = {
  title: { absolute: 'Rugo — Just ask Rugo' },
  description:
    'Say what you need in Marathi, Hindi or English. Rugo finds who can help near you, compares prices and keeps track of it for you.',
};

/** A full-width section. Its background sits below the WebGL scene; its content sits above it (z-10). */
function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('relative w-full scroll-mt-20 overflow-hidden px-gutter', className)}>
      <div className="relative z-10">{children}</div>
    </section>
  );
}

/**
 * Words that rise into place, each masked by its own box. The word carries the room for descenders (g, y) in its own
 * padding, so neither the mask nor a gradient fill (bg-clip-text paints only inside the box) cuts them off.
 */
function RisingWords({ text, className }: { text: string; className?: string }) {
  return text.split(' ').map((word, i) => (
    <span key={i} className="inline-block overflow-hidden align-bottom">
      <span data-hero-word className={cn('inline-block origin-bottom-left pb-[0.24em]', className)}>
        {word}
        {'\u00a0'}
      </span>
    </span>
  ));
}

/** One step of "How it works": its dot on the line, words, then the picture. */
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
    <li
      data-step
      className="relative grid grid-cols-1 items-center gap-10 py-section pl-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-20 lg:pl-16"
    >
      <span
        data-step-dot
        aria-hidden="true"
        className="absolute top-1/2 left-0 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_1.25rem_0.375rem_rgba(138,150,255,0.9)]"
      />
      <div data-reveal className="flex max-w-xl flex-col gap-4">
        <p className="eyebrow">
          {index} · {label}
        </p>
        <h3 className="text-display font-semibold">{title}</h3>
        <div className="text-lead text-white/75">{children}</div>
      </div>
      <div data-step-visual className="flex justify-center">
        {visual}
      </div>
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

const MARQUEE = [
  { text: 'AC repair near Kothrud, open now', lang: 'en' },
  { text: '10 किलो आटा सबसे सस्ता कहाँ?', lang: 'hi' },
  { text: 'माझ्या जवळचा इलेक्ट्रिशियन', lang: 'mr' },
  { text: 'Is it in stock?', lang: 'en' },
  { text: 'कल सुबह प्लंबर चाहिए', lang: 'hi' },
  { text: 'जवळचे मेडिकल दुकान उघडे आहे का?', lang: 'mr' },
];

function MarqueeRow() {
  return (
    <div className="flex shrink-0 items-center">
      {MARQUEE.map((m) => (
        <span key={m.text} lang={m.lang} className="flex items-center whitespace-nowrap">
          <span className="px-8 text-hero font-semibold text-transparent [-webkit-text-stroke:0.0625rem_rgba(255,255,255,0.55)]">
            {m.text}
          </span>
          <span className="size-3 shrink-0 rounded-full bg-ember" />
        </span>
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <main>
      {/* Hero */}
      <Section className="flex min-h-[calc(100dvh-4rem)] flex-col justify-center bg-gradient-to-b from-night via-deep to-violet pt-12 pb-section lg:min-h-[calc(100dvh-5rem)] lg:pt-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16">
          <div className="flex flex-col gap-6">
            <p data-hero-fade className="eyebrow">
              Voice-first help for everyday life in India
            </p>
            <h1 className="text-mega leading-[0.86] font-semibold tracking-[-0.02em]">
              <RisingWords text="Just ask" />
              <br />
              <RisingWords
                text="Rugo."
                className="bg-gradient-to-r from-white via-periwinkle to-ember bg-clip-text pr-[0.05em] text-transparent"
              />
            </h1>
            <p data-hero-fade className="max-w-xl text-lead text-white/80">
              Say what you need in Marathi, Hindi or English. Rugo finds who can help near you, compares prices and
              keeps track of it all, so you don&rsquo;t have to.
            </p>
            <div data-hero-fade className="flex flex-wrap items-center gap-3 pt-2">
              <a
                data-magnetic
                href="#how"
                className="rounded-full bg-white px-7 py-3.5 font-medium text-night transition-colors hover:bg-periwinkle"
              >
                See how it works
              </a>
              <a
                data-magnetic
                href="#pilot"
                className="glass rounded-full px-7 py-3.5 font-medium transition-colors hover:bg-white/20"
              >
                About the pilot
              </a>
            </div>
            <p data-hero-fade className="text-sm text-white/60">
              Closed pilot in Pune · Android app coming soon
            </p>
          </div>
          <div data-hero-fade className="flex flex-col items-center gap-4">
            <OrbSlot name="hero" className="aspect-square w-[16rem] sm:w-[20rem] lg:w-[30rem]" />
            <VoicePill />
          </div>
        </div>
        <div className="mt-12 flex items-end justify-between gap-6">
          <div
            aria-hidden="true"
            className="hidden items-center gap-3 text-xs tracking-[0.2em] text-white/60 uppercase lg:flex"
          >
            <span className="relative h-12 w-px overflow-hidden bg-white/15">
              <span data-scroll-cue className="absolute inset-0 bg-white" />
            </span>
            Scroll
          </div>
          <MotionToggle className="ml-auto" />
        </div>
      </Section>

      {/* How it works */}
      <Section id="how" className="bg-gradient-to-b from-violet via-deep to-night py-section">
        <div data-reveal className="flex max-w-2xl flex-col gap-4">
          <p className="eyebrow">How it works</p>
          <h2 className="text-display font-semibold">One conversation. Rugo does the running around.</h2>
        </div>
        <ol data-steps className="relative mt-6">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-px bg-white/15" />
          <span
            data-steps-line
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 origin-top bg-gradient-to-b from-white via-periwinkle to-ember shadow-[0_0_0.75rem_rgba(138,150,255,0.8)]"
          />
          {/* The line's glowing tip: it follows your reading position (motion only). */}
          <span
            data-steps-head
            aria-hidden="true"
            className="absolute top-0 left-0 hidden size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_1rem_0.375rem_rgba(255,255,255,0.85)]"
          />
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

      {/* What Rugo does: pinned with cards sliding sideways on desktop; a swipe row on phones. */}
      <section
        id="features"
        data-hscroll=""
        className="relative w-full scroll-mt-20 overflow-hidden bg-night py-section lg:flex lg:min-h-dvh lg:flex-col lg:justify-center"
      >
        <div className="relative z-10 flex flex-col gap-4 px-gutter lg:flex-row lg:items-end lg:justify-between">
          <div data-reveal className="flex max-w-2xl flex-col gap-4">
            <p className="eyebrow">What Rugo does today</p>
            <h2 className="text-display font-semibold">Small jobs, done properly.</h2>
          </div>
          <p className="text-sm text-white/60 lg:hidden">Swipe to see all six →</p>
        </div>
        <div className="relative z-10 mt-12 px-gutter">
          <ul
            data-hscroll-track
            className="-mx-gutter flex snap-x snap-mandatory gap-4 overflow-x-auto px-gutter pb-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0"
          >
            {FEATURES.map((f, i) => (
              <li key={f.title} className="w-[82%] shrink-0 snap-start sm:w-[22rem] lg:w-auto">
                <div
                  data-tilt
                  className="glass relative flex h-full min-h-[16rem] flex-col gap-3 overflow-hidden rounded-3xl p-panel transition-colors hover:border-periwinkle/60 lg:min-h-[20rem]"
                >
                  <span aria-hidden="true" className="tilt-glare pointer-events-none absolute inset-0" />
                  <span
                    aria-hidden="true"
                    className="text-hero font-semibold text-transparent [-webkit-text-stroke:0.0625rem_rgba(138,150,255,0.8)]"
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="mt-auto text-xl font-semibold lg:text-2xl">{f.title}</h3>
                  <p className="text-white/70">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* What people ask, in their own words (decorative; the same examples appear above). */}
      <div aria-hidden="true" className="relative z-10 w-full overflow-hidden border-y border-white/10 bg-night py-10">
        <div data-marquee-track className="flex w-max">
          <MarqueeRow />
          <MarqueeRow />
        </div>
      </div>

      {/* Languages */}
      <Section className="bg-gradient-to-b from-night to-deep py-section">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div data-reveal className="flex max-w-xl flex-col gap-4">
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
              <li
                key={l.label}
                lang={l.lang}
                data-reveal
                className="pill-light rounded-full px-8 py-4 text-2xl font-semibold"
              >
                {l.label}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Privacy */}
      <Section id="privacy" className="bg-deep py-section">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-20">
          <div data-reveal className="flex max-w-xl flex-col gap-4">
            <p className="eyebrow">Your privacy</p>
            <h2 className="text-display font-semibold">Your details stay yours.</h2>
            <Link href="/privacy" className="w-fit rounded text-periwinkle underline-offset-4 hover:underline">
              Read the privacy notice (draft) →
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {PRIVACY.map((p) => (
              <li key={p} data-reveal className="glass flex gap-4 rounded-2xl px-5 py-4 text-white/85">
                <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-ember" />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Pilot: the network gathers back into Rugo's orb. */}
      <Section id="pilot" className="bg-gradient-to-b from-deep via-violet to-periwinkle py-section">
        <div className="flex flex-col items-center gap-6 text-center">
          <OrbSlot name="pilot" className="aspect-square w-[14rem] lg:w-[22rem]" />
          <p data-reveal className="eyebrow text-white/85">
            Where Rugo is today
          </p>
          <h2 data-reveal className="max-w-3xl text-display font-semibold">
            Rugo is in a closed pilot in Pune.
          </h2>
          {/* No reveal animation: the pilot status must never be hidden (e2e checks it). */}
          <p className="max-w-2xl text-lead text-white/85">
            Rugo is not taking requests from the public yet. We are starting with a small group, so every request gets
            proper care. The Android app and the Rugo phone line will open to more people after the pilot.
          </p>
        </div>
      </Section>
    </main>
  );
}
