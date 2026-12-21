'use client';

import { useEffect, useRef } from 'react';

/**
 * Rugo's orb for the web: soft blurred gradient blobs that morph slowly and swell with the voice level.
 * `level()` is read every frame, so the orb follows speech without re-rendering React.
 */
export function OrbCanvas({
  size = 260,
  level,
  paused = false,
}: {
  size?: number;
  level: () => number;
  /** Draws one still frame (the public site's pause control). */
  paused?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Sized here, not with a style attribute: the page's security policy blocks inline styles.
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let smooth = 0;
    let t = 0;
    let last = performance.now();
    let frame = 0;
    const c = size / 2;

    const blob = (r: number, wobble: number, seed: number, phase: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 64; i += 1) {
        const a = (i / 64) * Math.PI * 2;
        const k =
          1 +
          wobble * 0.55 * Math.sin(3 * a + phase * 0.9 + seed) +
          wobble * 0.3 * Math.sin(5 * a - phase * 1.3 + seed * 2) +
          wobble * 0.15 * Math.sin(7 * a + phase * 0.6);
        const x = c + r * k * Math.cos(a);
        const y = c + r * k * Math.sin(a) * 0.92;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    const gradient = (stops: [number, string][], cx = c, cy = c, r = size * 0.4) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      for (const [o, color] of stops) g.addColorStop(o, color);
      return g;
    };

    const draw = (now: number) => {
      const dt = Math.min(50, now - last) / 1000;
      last = now;
      smooth += (level() - smooth) * 0.2;
      t += dt * (reduce ? 0.2 : 0.8 + smooth * 3);
      const swell = 1 + smooth * 0.12;
      ctx.clearRect(0, 0, size, size);

      // Soft glow behind everything.
      ctx.filter = 'blur(18px)';
      blob(size * 0.3 * swell, 0.08, 0, t * 0.7);
      ctx.fillStyle = gradient([
        [0, 'rgba(246,238,230,0.9)'],
        [0.5, 'rgba(143,128,238,0.55)'],
        [1, 'rgba(185,199,212,0)'],
      ]);
      ctx.fill();
      ctx.filter = 'none';

      // Stacked translucent ribbons that twist slowly: the glassy swirl.
      const ribbons = 16;
      for (let i = 0; i < ribbons; i += 1) {
        const f = i / (ribbons - 1);
        const angle = t * 0.35 + f * 1.4 + Math.sin(t * 0.5 + f * 3) * 0.25;
        const rx = size * (0.3 - f * 0.05) * swell * (1 + 0.04 * Math.sin(t + f * 6));
        const ry = size * (0.12 + 0.1 * Math.abs(Math.sin(t * 0.4 + f * 2.2))) * swell;
        ctx.save();
        ctx.translate(c, c + (f - 0.5) * size * 0.08);
        ctx.rotate(angle);
        const g = ctx.createLinearGradient(-rx, 0, rx, 0);
        g.addColorStop(0, '#3B3C9C');
        g.addColorStop(0.45, '#8F80EE');
        g.addColorStop(0.7, '#F2A57A');
        g.addColorStop(1, '#F6EEE6');
        ctx.strokeStyle = g;
        ctx.globalAlpha = 0.18 + 0.22 * Math.sin(f * Math.PI);
        ctx.lineWidth = size * 0.022;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Bright core and a glossy highlight.
      ctx.filter = 'blur(6px)';
      blob(size * 0.1 * swell, 0.2, 3.1, t * 1.6);
      ctx.fillStyle = gradient(
        [
          [0, 'rgba(255,248,240,0.95)'],
          [1, 'rgba(242,165,122,0)'],
        ],
        c,
        c,
        size * 0.14,
      );
      ctx.fill();
      ctx.filter = 'blur(10px)';
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.ellipse(c - size * 0.1, c - size * 0.13, size * 0.08, size * 0.05, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.filter = 'none';
      if (!paused) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [size, level, paused]);
  return <canvas ref={ref} aria-hidden="true" />;
}
