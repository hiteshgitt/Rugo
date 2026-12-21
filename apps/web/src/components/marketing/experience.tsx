'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { HeroOrb } from './hero-orb';
import { BRANCHES, PARTS } from './structure';
import { useMotionPaused } from './motion';
import type { SceneState } from './scene';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** null while starting, then whether the WebGL backdrop is running. */
const WebGL = createContext<{ on: boolean | null; set: (on: boolean) => void }>({ on: null, set: () => undefined });

export function ExperienceProvider({ children }: { children: ReactNode }) {
  const [on, set] = useState<boolean | null>(null);
  return <WebGL.Provider value={{ on, set }}>{children}</WebGL.Provider>;
}

const nf = new Intl.NumberFormat('en-IN');

/**
 * The project structure's labels and controls, laid over the particles (hidden until the structure forms).
 * Branch names are plain labels; each part is a button: hover, focus or tap opens its wheel in the scene and its card.
 * Each label is two boxes: the outer one is placed (CSS translate), the inner one is animated by GSAP, which would
 * otherwise replace the CSS translate with its own transform.
 */
function ProjectLabels({ name, open }: { name: string; open: boolean }) {
  const [active, setActive] = useState<string | null>(null);
  const show = (key: string | null) => {
    setActive(key);
    const index = key ? PARTS.findIndex((p) => p.key === key) : -1;
    window.dispatchEvent(new CustomEvent<OrbHover>(ORB_HOVER, { detail: { index } }));
  };
  const current = open ? PARTS.find((p) => p.key === active) : undefined;
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {BRANCHES.map((b) => (
        <span
          key={b.key}
          aria-hidden="true"
          className={cn('absolute translate-x-[1.1rem] -translate-y-1/2 lg:translate-x-[1.6rem]', b.at)}
        >
          <span
            data-orb-label={name}
            className="invisible block font-mono text-xs whitespace-nowrap text-white/80 opacity-0 lg:text-sm"
          >
            {b.label}
          </span>
        </span>
      ))}
      {PARTS.map((p) => (
        <span key={p.key} className={cn('absolute aspect-square w-[13%] -translate-x-1/2 -translate-y-1/2', p.at)}>
          <span data-orb-label={name} className="invisible block size-full opacity-0">
            <button
              type="button"
              aria-expanded={active === p.key}
              aria-controls={`${name}-part-${p.key}`}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') show(p.key);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') show(null);
              }}
              onFocus={(e) => {
                // Keyboard focus opens it; a tap focuses too, but its click does the toggling.
                if (e.currentTarget.matches(':focus-visible')) show(p.key);
              }}
              onBlur={() => show(null)}
              onClick={() => show(active === p.key ? null : p.key)}
              className="pointer-events-auto block size-full cursor-pointer rounded-full"
            >
              <span className="sr-only">
                {p.path}: {p.files} files
              </span>
            </button>
            <span
              aria-hidden="true"
              className="absolute top-full left-1/2 hidden -translate-x-1/2 font-mono text-xs whitespace-nowrap text-white/75 lg:block"
            >
              {p.name}
            </span>
          </span>
        </span>
      ))}
      {current ? (
        <div
          id={`${name}-part-${current.key}`}
          className="absolute top-[calc(100%_+_0.5rem)] left-1/2 z-20 w-[16rem] -translate-x-1/2 rounded-2xl border border-white/20 bg-night/90 p-4 text-left shadow-[0_1.25rem_3.75rem_-1rem_rgba(0,0,0,0.6)] backdrop-blur-xl lg:w-[20rem]"
        >
          <p className="font-mono text-sm text-periwinkle">{current.path}/</p>
          <p className="mt-1.5 text-sm text-white/85">{current.about}</p>
          <p className="mt-3 text-xs text-white/60">
            {nf.format(current.files)} files · {nf.format(current.lines)} lines
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-white/80">
            {current.inside.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-periwinkle" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <span aria-hidden="true" className="absolute top-[-3%] left-1/2 -translate-x-1/2 lg:hidden">
        <span data-orb-label={name} className="invisible block text-xs whitespace-nowrap text-white/60 opacity-0">
          Tap a cluster for details
        </span>
      </span>
    </div>
  );
}

/**
 * Where Rugo's orb sits. The WebGL orb is drawn over this box; without WebGL the 2D orb is drawn inside it. Tapping
 * the orb opens "how Rugo works": the orb bursts and its particles settle into that structure; tapping again (or
 * scrolling on) gathers it back.
 */
export function OrbSlot({ name, className }: { name: 'hero' | 'pilot'; className?: string }) {
  const { on } = useContext(WebGL);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(ORB_CLOSED, close);
    return () => window.removeEventListener(ORB_CLOSED, close);
  }, []);
  return (
    <div data-orb-slot={name} className={cn('relative', className)}>
      {on === false ? <HeroOrb /> : null}
      {on ? (
        <>
          <button
            type="button"
            aria-pressed={open}
            onClick={() => {
              setOpen(!open);
              window.dispatchEvent(new CustomEvent<OrbToggle>(ORB_TOGGLE, { detail: { name, open: !open } }));
            }}
            className="group absolute inset-[12%] cursor-pointer rounded-full"
          >
            <span className="sr-only">Show how Rugo is built</span>
            <span
              aria-hidden="true"
              className={cn(
                'absolute left-1/2 -translate-x-1/2 text-xs tracking-[0.18em] whitespace-nowrap text-white/45 uppercase transition-colors group-hover:text-white/80',
                open ? '-bottom-[4.5rem]' : '-bottom-6',
              )}
            >
              {open ? 'Tap to gather' : 'Tap the orb'}
            </span>
          </button>
          <ProjectLabels name={name} open={open} />
        </>
      ) : null}
    </div>
  );
}

interface OrbToggle {
  name: string;
  open: boolean;
}
/** Sent by an orb's button: open or close the structure. */
const ORB_TOGGLE = 'rugo:orb-toggle';
interface OrbHover {
  /** Index into PARTS, or −1 for none. */
  index: number;
}
/** Sent by a part's button: open (or close) that part's wheel. */
const ORB_HOVER = 'rugo:orb-hover';
/** Sent by the scroll choreography when it gathers the orb back, so the buttons reset. */
const ORB_CLOSED = 'rugo:orb-closed';

const DESKTOP = '(min-width: 64rem)';
/** Scroll morph at which the network has fully replaced a scattered orb (the scene fades the scatter out by then). */
const MORPH_TAKES_OVER = 0.85;
const MOTION = '(prefers-reduced-motion: no-preference)';

/**
 * The public site's motion: the WebGL backdrop, Lenis smooth scrolling and the GSAP choreography. Reduced motion
 * keeps the page still (no smoothing, reveals, pinning or morphing); the pause button stops every loop.
 */
export function Experience() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const paused = useMotionPaused();
  const { set: setWebgl } = useContext(WebGL);
  const loops = useRef<gsap.core.Animation[]>([]);
  // Shared with the render loop; mutated from effects and scroll callbacks, never rendered.
  const sceneState = useRef<SceneState>({
    morph: 0,
    fade: 1,
    burst: 0,
    form: 0,
    hover: -1,
    hoverAmt: 0,
    anchor: null,
    px: 0,
    py: 0,
    paused: false,
    reduced: true,
  });

  // Tap the orb: it bursts, the particles settle into "how Rugo works" and the labels appear; tap again to gather it.
  // Scrolling on carries the particles into the network, and the orb is whole again when you come back (see sync).
  // Reduced motion: the structure simply appears and disappears.
  useEffect(() => {
    const state = sceneState.current;
    const onToggle = (e: Event) => {
      const { name, open } = (e as CustomEvent<OrbToggle>).detail;
      const labels = document.querySelectorAll(`[data-orb-label="${name}"]`);
      gsap.killTweensOf([state, ...labels]);
      if (state.reduced) {
        state.burst = 0;
        state.form = open ? 1 : 0;
        if (!open) state.hoverAmt = 0;
        gsap.set(labels, { autoAlpha: open ? 1 : 0 });
        return;
      }
      if (open) {
        gsap
          .timeline()
          .to(state, { burst: 1, duration: 0.5, ease: 'expo.out' })
          .to(state, { form: 1, duration: 1.4, ease: 'power3.inOut' }, 0.25)
          .fromTo(
            labels,
            { autoAlpha: 0, y: 12, scale: 0.92 },
            { autoAlpha: 1, y: 0, scale: 1, duration: 0.6, ease: 'back.out(2)', stagger: 0.07 },
            1.2,
          );
      } else {
        gsap.to(state, { hoverAmt: 0, duration: 0.3 });
        gsap
          .timeline()
          .to(labels, { autoAlpha: 0, duration: 0.25 })
          .to(state, { form: 0, duration: 0.9, ease: 'power3.inOut' }, 0)
          .to(state, { burst: 0, duration: 2, ease: 'elastic.out(1, 0.45)' }, 0.35);
      }
    };
    window.addEventListener(ORB_TOGGLE, onToggle);
    return () => window.removeEventListener(ORB_TOGGLE, onToggle);
  }, []);

  // A part hovered (or tapped): its cluster opens into a wheel of its sub-folders and the rest dims.
  useEffect(() => {
    const state = sceneState.current;
    const onHover = (e: Event) => {
      const { index } = (e as CustomEvent<OrbHover>).detail;
      gsap.killTweensOf(state, 'hoverAmt');
      if (index >= 0) {
        if (state.hover !== index) state.hoverAmt = 0;
        state.hover = index;
      }
      const to = index >= 0 ? 1 : 0;
      if (state.reduced) state.hoverAmt = to;
      else gsap.to(state, { hoverAmt: to, duration: index >= 0 ? 0.7 : 0.4, ease: 'power3.out' });
    };
    window.addEventListener(ORB_HOVER, onHover);
    return () => window.removeEventListener(ORB_HOVER, onHover);
  }, []);

  // WebGL backdrop.
  useEffect(() => {
    const el = canvas.current;
    const state = sceneState.current;
    if (!el) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onQuery = () => {
      state.reduced = query.matches;
    };
    onQuery();
    query.addEventListener('change', onQuery);
    state.anchor = document.querySelector('[data-orb-slot="hero"]');
    let stop: (() => void) | null = null;
    let cancelled = false;
    void startSafely(el, state).then((s) => {
      if (cancelled) s?.();
      else {
        stop = s;
        setWebgl(s !== null);
      }
    });
    return () => {
      cancelled = true;
      stop?.();
      query.removeEventListener('change', onQuery);
    };
  }, [setWebgl]);

  // Pause: stop the scene's clock and every looping tween (WCAG 2.2.2).
  useEffect(() => {
    sceneState.current.paused = paused;
    for (const loop of loops.current) {
      if (paused) loop.pause();
      else loop.resume();
    }
  }, [paused]);

  useGSAP(() => {
    const state = sceneState.current;
    const heroSlot = document.querySelector('[data-orb-slot="hero"]');
    const pilotSlot = document.querySelector('[data-orb-slot="pilot"]');
    const mm = gsap.matchMedia();

    mm.add({ motion: MOTION, desktop: DESKTOP }, (ctx) => {
      const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
      if (!motion) {
        state.morph = 0;
        state.fade = 1;
        state.anchor = heroSlot;
        return;
      }
      const cleanups: (() => void)[] = [];

      // Smooth scrolling, driven by GSAP's clock so ScrollTrigger stays in step.
      const lenis = new Lenis({ lerp: 0.09, anchors: { offset: -80 } });
      lenis.on('scroll', ScrollTrigger.update);
      const tick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      cleanups.push(() => {
        gsap.ticker.remove(tick);
        lenis.destroy();
      });

      // Scene: orb in the hero → network through How it works → dimmer behind content → orb again at the pilot.
      let into = 0;
      let out = 0;
      let dim = 0;
      const sync = () => {
        state.morph = Math.max(0, into - out);
        // Scrolling on hides the structure's labels; once the network has formed, the burst is spent, so coming
        // back shows the whole orb again.
        if (state.morph > 0.02 && state.form > 0) {
          gsap.to('[data-orb-label]', { autoAlpha: 0, duration: 0.25, overwrite: true });
        } else if (state.morph <= 0.02 && state.form > 0.95 && state.anchor) {
          // Came back before the network formed: the structure is still there, so show its labels again.
          const name = state.anchor.getAttribute('data-orb-slot');
          gsap.to(`[data-orb-label="${name}"]`, { autoAlpha: 1, duration: 0.4, overwrite: true });
        }
        if (state.morph >= MORPH_TAKES_OVER && (state.burst > 0 || state.form > 0)) {
          gsap.killTweensOf(state);
          state.burst = 0;
          state.form = 0;
          state.hoverAmt = 0;
          window.dispatchEvent(new Event(ORB_CLOSED));
        }
        state.anchor = out > 0 ? pilotSlot : heroSlot;
        state.fade = 1 - 0.55 * dim * (1 - out);
      };
      ScrollTrigger.create({
        trigger: '#how',
        start: 'top bottom',
        end: 'top 15%',
        scrub: true,
        onUpdate: (s) => {
          into = s.progress;
          sync();
        },
      });
      ScrollTrigger.create({
        trigger: '#features',
        start: 'top bottom',
        end: 'top top',
        scrub: true,
        onUpdate: (s) => {
          dim = s.progress;
          sync();
        },
      });
      ScrollTrigger.create({
        trigger: '#pilot',
        start: 'top bottom',
        end: 'center center',
        scrub: true,
        onUpdate: (s) => {
          out = s.progress;
          sync();
        },
      });

      // Hero entrance.
      const intro = gsap.timeline({ defaults: { ease: 'expo.out' } });
      intro
        .from('[data-hero-word]', { yPercent: 115, rotate: 4, duration: 1.4, stagger: 0.09 }, 0.15)
        .from('[data-hero-fade]', { y: 28, autoAlpha: 0, duration: 1.2, stagger: 0.1 }, 0.55);

      // Reveals as sections come in.
      gsap.set('[data-reveal]', { y: 56, autoAlpha: 0 });
      ScrollTrigger.batch('[data-reveal]', {
        start: 'top 88%',
        once: true,
        onEnter: (els) =>
          gsap.to(els, { y: 0, autoAlpha: 1, duration: 1.2, ease: 'expo.out', stagger: 0.09, overwrite: true }),
      });

      // How it works: the line fills as you read; each step lights up; pictures tip into place.
      // The line's tip sits exactly on the reading line (60% down the screen), and each dot lights up when the tip
      // reaches it, so the line always shows where you are.
      const steps = document.querySelector<HTMLElement>('[data-steps]');
      const readLine = { trigger: steps, start: 'top 60%', end: 'bottom 60%', scrub: true };
      gsap.fromTo('[data-steps-line]', { scaleY: 0 }, { scaleY: 1, ease: 'none', scrollTrigger: readLine });
      const head = document.querySelector('[data-steps-head]');
      if (head && steps) {
        gsap.set(head, { display: 'block' });
        gsap.fromTo(
          head,
          { y: 0 },
          { y: () => steps.offsetHeight, ease: 'none', scrollTrigger: { ...readLine, invalidateOnRefresh: true } },
        );
        cleanups.push(() => {
          gsap.set(head, { clearProps: 'display' });
        });
      }
      for (const step of gsap.utils.toArray<HTMLElement>('[data-step]')) {
        const dot = step.querySelector('[data-step-dot]');
        const visual = step.querySelector('[data-step-visual]');
        if (dot)
          gsap.fromTo(
            dot,
            { scale: 0.4, autoAlpha: 0.35 },
            {
              scale: 1,
              autoAlpha: 1,
              duration: 0.6,
              ease: 'back.out(3)',
              scrollTrigger: { trigger: dot, start: 'center 60%', toggleActions: 'play none none reverse' },
            },
          );
        if (visual)
          gsap.fromTo(
            visual,
            { rotationX: 22, y: 90, autoAlpha: 0, transformPerspective: 1200 },
            {
              rotationX: 0,
              y: 0,
              autoAlpha: 1,
              ease: 'power2.out',
              scrollTrigger: { trigger: step, start: 'top 85%', end: 'top 35%', scrub: 0.6 },
            },
          );
      }

      // Example requests run past; faster while you scroll.
      const marquee = gsap.to('[data-marquee-track]', { xPercent: -50, repeat: -1, duration: 45, ease: 'none' });
      loops.current.push(marquee);
      ScrollTrigger.create({
        onUpdate: (s) => {
          if (marquee.paused()) return;
          const boost = 1 + Math.min(Math.abs(s.getVelocity()) / 350, 5);
          gsap.to(marquee, { timeScale: boost * (s.direction === -1 ? -1 : 1), duration: 0.2, overwrite: true });
          gsap.to(marquee, { timeScale: 1, duration: 1.2, delay: 0.25, ease: 'power2.out' });
        },
      });

      // Scroll cue.
      const cue = gsap.fromTo(
        '[data-scroll-cue]',
        { scaleY: 0, transformOrigin: 'top' },
        { scaleY: 1, duration: 1.4, ease: 'power2.inOut', repeat: -1, yoyo: true },
      );
      loops.current.push(cue);
      if (state.paused) for (const loop of loops.current) loop.pause();

      // Reading progress, and a header that steps aside while you read down.
      if (progress.current)
        gsap.fromTo(
          progress.current,
          { scaleX: 0 },
          { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } },
        );
      const header = document.querySelector('[data-site-header]');
      if (header) {
        const show = gsap.quickTo(header, 'yPercent', { duration: 0.45, ease: 'power3.out' });
        ScrollTrigger.create({
          start: 'top -120',
          end: 'max',
          onUpdate: (s) => {
            // Never hide it while it holds keyboard focus.
            show(s.direction === 1 && !header.matches(':focus-within') ? -100 : 0);
          },
          onLeaveBack: () => {
            show(0);
          },
        });
        const onFocus = () => {
          show(0);
        };
        header.addEventListener('focusin', onFocus);
        cleanups.push(() => header.removeEventListener('focusin', onFocus));
      }

      if (desktop) {
        // What Rugo does: the cards slide sideways while the section holds still.
        const section = document.querySelector<HTMLElement>('[data-hscroll]');
        const track = section?.querySelector<HTMLElement>('[data-hscroll-track]');
        if (section && track) {
          section.dataset.hscroll = 'on';
          const distance = () => Math.max(0, track.scrollWidth - (track.parentElement?.clientWidth ?? 0));
          gsap.to(track, {
            x: () => -distance(),
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              pin: true,
              start: 'top top',
              end: () => `+=${distance()}`,
              scrub: 0.8,
              invalidateOnRefresh: true,
            },
          });
          cleanups.push(() => {
            section.dataset.hscroll = '';
          });
        }

        const fine = window.matchMedia('(pointer: fine)').matches;
        if (fine) {
          // Pointer: tilts the orb, follows with a soft glow, pulls buttons, tips cards.
          const glowX = cursor.current ? gsap.quickTo(cursor.current, 'x', { duration: 0.8, ease: 'power3' }) : null;
          const glowY = cursor.current ? gsap.quickTo(cursor.current, 'y', { duration: 0.8, ease: 'power3' }) : null;
          if (cursor.current) gsap.to(cursor.current, { autoAlpha: 1, duration: 1 });
          const onMove = (e: PointerEvent) => {
            state.px = (e.clientX / window.innerWidth) * 2 - 1;
            state.py = -((e.clientY / window.innerHeight) * 2 - 1);
            glowX?.(e.clientX);
            glowY?.(e.clientY);
          };
          window.addEventListener('pointermove', onMove);
          cleanups.push(() => window.removeEventListener('pointermove', onMove));

          for (const el of gsap.utils.toArray<HTMLElement>('[data-magnetic]')) {
            const x = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3' });
            const y = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3' });
            const move = (e: PointerEvent) => {
              const r = el.getBoundingClientRect();
              x((e.clientX - r.left - r.width / 2) * 0.3);
              y((e.clientY - r.top - r.height / 2) * 0.4);
            };
            const leave = () => {
              x(0);
              y(0);
            };
            el.addEventListener('pointermove', move);
            el.addEventListener('pointerleave', leave);
            cleanups.push(() => {
              el.removeEventListener('pointermove', move);
              el.removeEventListener('pointerleave', leave);
            });
          }

          for (const el of gsap.utils.toArray<HTMLElement>('[data-tilt]')) {
            gsap.set(el, { transformPerspective: 900 });
            const rx = gsap.quickTo(el, 'rotationX', { duration: 0.6, ease: 'power3' });
            const ry = gsap.quickTo(el, 'rotationY', { duration: 0.6, ease: 'power3' });
            const move = (e: PointerEvent) => {
              const r = el.getBoundingClientRect();
              const fx = (e.clientX - r.left) / r.width;
              const fy = (e.clientY - r.top) / r.height;
              rx((0.5 - fy) * 10);
              ry((fx - 0.5) * 12);
              el.style.setProperty('--mx', `${fx * 100}%`);
              el.style.setProperty('--my', `${fy * 100}%`);
            };
            const leave = () => {
              rx(0);
              ry(0);
            };
            el.addEventListener('pointermove', move);
            el.addEventListener('pointerleave', leave);
            cleanups.push(() => {
              el.removeEventListener('pointermove', move);
              el.removeEventListener('pointerleave', leave);
            });
          }
        }
      }

      return () => {
        for (const c of cleanups) c();
        loops.current = [];
        state.morph = 0;
        state.fade = 1;
        state.anchor = heroSlot;
      };
    });
    return () => mm.revert();
  });

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[5] h-dvh w-full" />
      <div
        ref={cursor}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-[6] size-[28rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(138,150,255,0.16),transparent_65%)] opacity-0 mix-blend-screen"
      />
      <span
        ref={progress}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-50 h-0.5 w-full origin-left scale-x-0 bg-gradient-to-r from-periwinkle via-white to-ember"
      />
    </>
  );
}

/** Loads the scene; any failure (no WebGL, old browser) leaves the page with its 2D orb. */
async function startSafely(canvas: HTMLCanvasElement, state: SceneState) {
  try {
    const { startScene } = await import('./scene');
    return await startScene(canvas, state);
  } catch {
    return null;
  }
}
