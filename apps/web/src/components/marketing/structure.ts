/**
 * "How Rugo works" as a structure the orb's particles form when it is tapped. Conceptual only: what the public site
 * already says (no API routes, webhooks or vendor internals, which would help an attacker more than a visitor).
 *
 * Positions are in orb units: 1 = 40% of the orb slot's width from its centre (the scene draws the orb at 0.8 of the
 * slot's half-width). Label classes are written out so Tailwind sees them; they must match x/y:
 * left = 50 + x·40 %, top = 50 − y·40 %.
 */

export type Tint = 'in' | 'look' | 'act';

export interface StructureNode {
  key: string;
  title: string;
  note: string;
  x: number;
  y: number;
  tint: Tint;
  /** Where the label sits on desktop, relative to the node. */
  side: 'left' | 'right' | 'top';
  /** Position classes for the label (see the formula above). */
  at: string;
}

export const HUB = { title: 'Rugo', note: 'understands what you need' };

export const NODES: StructureNode[] = [
  {
    key: 'voice',
    title: 'Your voice',
    note: 'मराठी · हिंदी · English',
    x: -0.94,
    y: 0.34,
    tint: 'in',
    side: 'left',
    at: 'left-[12.4%] top-[36.4%]',
  },
  {
    key: 'app',
    title: 'Rugo app',
    note: 'Talk, requests, updates',
    x: -0.94,
    y: -0.34,
    tint: 'in',
    side: 'left',
    at: 'left-[12.4%] top-[63.6%]',
  },
  {
    key: 'places',
    title: 'Businesses near you',
    note: 'from Google',
    x: -0.09,
    y: 1,
    tint: 'look',
    side: 'right',
    at: 'left-[46.4%] top-[10%]',
  },
  {
    key: 'prices',
    title: 'Online prices',
    note: 'only prices it can see',
    x: 0.71,
    y: 0.71,
    tint: 'look',
    side: 'right',
    at: 'left-[78.4%] top-[21.6%]',
  },
  {
    key: 'quotes',
    title: 'Shop quotes',
    note: 'from shops near you',
    x: 1,
    y: 0,
    tint: 'look',
    side: 'right',
    at: 'left-[90%] top-[50%]',
  },
  {
    key: 'ask',
    title: 'Ask the shop',
    note: 'a person at Rugo calls',
    x: 0.71,
    y: -0.71,
    tint: 'act',
    side: 'right',
    at: 'left-[78.4%] top-[78.4%]',
  },
  {
    key: 'updates',
    title: 'Your updates',
    note: 'answers in your app',
    x: -0.34,
    y: -0.94,
    tint: 'act',
    side: 'left',
    at: 'left-[36.4%] top-[87.6%]',
  },
];

/** Connections, from → to ('hub' is Rugo). Particles flow along each, in that direction. */
export const EDGES: [string, string][] = [
  ['voice', 'hub'],
  ['app', 'hub'],
  ['hub', 'places'],
  ['hub', 'prices'],
  ['hub', 'quotes'],
  ['hub', 'ask'],
  ['ask', 'updates'],
  ['hub', 'updates'],
];

/** The privacy ring that orbits the structure. */
export const RING = { radius: 1.3, note: 'No OTPs asked · what you say is deleted after 30 days' };

const TINT: Record<Tint, number> = { in: 0, look: 1, act: 2 };

/**
 * Per-point targets for the structure. Kinds (aKind): 0 = still point at A; 1 = flowing from A to B with phase T;
 * 2 = ring point (A.x = angle, A.y = radius). aTint: 0 periwinkle, 1 white, 2 ember.
 */
export function structureTargets(count: number) {
  const a = new Float32Array(count * 3);
  const b = new Float32Array(count * 3);
  const t = new Float32Array(count);
  const kind = new Float32Array(count);
  const tint = new Float32Array(count);
  const pos = (key: string) => {
    if (key === 'hub') return [0, 0];
    const n = NODES.find((node) => node.key === key);
    return n ? [n.x, n.y] : [0, 0];
  };
  const tintOf = (key: string) => {
    const n = NODES.find((node) => node.key === key);
    return n ? TINT[n.tint] : 0;
  };
  const shell = (r: number) => {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = Math.random() < 0.25 ? Math.random() : 1;
    return [Math.cos(th) * s * r * k, u * r * k, Math.sin(th) * s * r * k * 0.6];
  };

  const hubShare = 0.16;
  const nodeShare = 0.34;
  const edgeShare = 0.36;
  for (let i = 0; i < count; i += 1) {
    const f = i / count;
    if (f < hubShare) {
      const p = shell(0.22);
      a.set(p, i * 3);
      tint[i] = 1;
    } else if (f < hubShare + nodeShare) {
      const n = NODES[i % NODES.length]!;
      const p = shell(0.085);
      a.set([n.x + (p[0] ?? 0), n.y + (p[1] ?? 0), p[2] ?? 0], i * 3);
      tint[i] = TINT[n.tint];
    } else if (f < hubShare + nodeShare + edgeShare) {
      const [from, to] = EDGES[i % EDGES.length]!;
      const [ax, ay] = pos(from);
      const [bx, by] = pos(to);
      const jitter = () => (Math.random() - 0.5) * 0.025;
      a.set([(ax ?? 0) + jitter(), (ay ?? 0) + jitter(), 0], i * 3);
      b.set([(bx ?? 0) + jitter(), (by ?? 0) + jitter(), 0], i * 3);
      t[i] = Math.random();
      kind[i] = 1;
      tint[i] = to === 'hub' ? tintOf(from) : tintOf(to);
    } else {
      a.set([Math.random() * Math.PI * 2, RING.radius + (Math.random() - 0.5) * 0.03, 0], i * 3);
      kind[i] = 2;
      tint[i] = Math.random() < 0.12 ? 2 : 0;
    }
  }
  return { a, b, t, kind, tint };
}
