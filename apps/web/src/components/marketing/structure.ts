/**
 * Rugo's real project structure, drawn by the orb's particles when it is tapped: a tree from rugo/ to apps/,
 * packages/ and tests/. Each part is a cluster sized by its real number of files; hovering one opens it into a wheel
 * whose spokes are its sub-folders, with a card of details.
 *
 * The repository is public, so this shows nothing new; it still stays at folder level (no route names, deployment
 * scripts or security notes). Counted 2026-12-21 with git ls-files (.ts, .tsx, .js, .mjs, .sql, .css).
 *
 * Positions are in orb units: 1 = 40% of the orb slot's width from its centre. The `at` classes are written out so
 * Tailwind sees them, and must match x/y: left = 50 + x·40 %, top = 50 − y·40 %.
 */

export type Group = 'app' | 'package' | 'tests';

export interface ProjectPart {
  key: string;
  path: string;
  name: string;
  group: Group;
  x: number;
  y: number;
  files: number;
  lines: number;
  about: string;
  /** Sub-folders or main pieces; each is one spoke of the wheel. */
  inside: string[];
  at: string;
}

export interface Branch {
  key: string;
  label: string;
  x: number;
  y: number;
  at: string;
}

export const PARTS: ProjectPart[] = [
  {
    key: 'web',
    path: 'apps/web',
    name: 'web',
    group: 'app',
    x: -1.18,
    y: -0.05,
    files: 176,
    lines: 9100,
    about: 'This website, the staff screens and Rugo’s API (Next.js).',
    inside: ['app/ · pages and API', 'components/', 'server/'],
    at: 'left-[2.8%] top-[52.0%]',
  },
  {
    key: 'voice',
    path: 'apps/voice-gateway',
    name: 'voice-gateway',
    group: 'app',
    x: -0.72,
    y: -0.3,
    files: 9,
    lines: 1547,
    about: 'Live voice: carries a call to the AI and back, in real time.',
    inside: ['call', 'audio', 'server'],
    at: 'left-[21.2%] top-[62.0%]',
  },
  {
    key: 'mobile',
    path: 'apps/mobile',
    name: 'mobile',
    group: 'app',
    x: -1.05,
    y: -0.72,
    files: 27,
    lines: 3882,
    about: 'The Android app (Expo, React Native).',
    inside: ['app/ · screens', 'src/ · sign-in, API, strings'],
    at: 'left-[8.0%] top-[78.8%]',
  },
  {
    key: 'worker',
    path: 'apps/worker',
    name: 'worker',
    group: 'app',
    x: -0.55,
    y: -0.92,
    files: 1,
    lines: 170,
    about: 'Background jobs: sends queued messages and tidies up.',
    inside: ['src/'],
    at: 'left-[28.0%] top-[86.8%]',
  },
  {
    key: 'core',
    path: 'packages/core',
    name: 'core',
    group: 'package',
    x: 1.18,
    y: -0.05,
    files: 47,
    lines: 7296,
    about: 'Rugo’s rules, kept free of any framework or vendor.',
    inside: ['requests · prices · conversations', 'consent · privacy · payments', '15 modules in all'],
    at: 'left-[97.2%] top-[52.0%]',
  },
  {
    key: 'adapters',
    path: 'packages/adapters',
    name: 'adapters',
    group: 'package',
    x: 0.72,
    y: -0.3,
    files: 23,
    lines: 2579,
    about: 'Connections to outside services, each behind a port.',
    inside: ['maps and places', 'speech and live voice', 'messaging and sign-in'],
    at: 'left-[78.8%] top-[62.0%]',
  },
  {
    key: 'db',
    path: 'packages/db',
    name: 'db',
    group: 'package',
    x: 1.05,
    y: -0.72,
    files: 38,
    lines: 3603,
    about: 'Database schema, repositories and the job queue.',
    inside: ['src/ · repositories', 'migrations/ · 24 so far'],
    at: 'left-[92.0%] top-[78.8%]',
  },
  {
    key: 'config',
    path: 'packages/config',
    name: 'config',
    group: 'package',
    x: 0.55,
    y: -0.92,
    files: 8,
    lines: 541,
    about: 'Settings, logging, and redaction of personal data in logs.',
    inside: ['env', 'logger', 'redact'],
    at: 'left-[72.0%] top-[86.8%]',
  },
  {
    key: 'tests',
    path: 'tests',
    name: 'tests',
    group: 'tests',
    x: 0.0,
    y: -0.42,
    files: 31,
    lines: 6374,
    about: 'Unit, integration and end-to-end tests run on every change.',
    inside: ['integration/', 'unit/ · eval/', 'e2e/'],
    at: 'left-[50.0%] top-[66.8%]',
  },
];

export const BRANCHES: Branch[] = [
  { key: 'root', label: 'rugo/', x: 0.0, y: 1.02, at: 'left-[50.0%] top-[9.2%]' },
  { key: 'apps', label: 'apps/', x: -0.62, y: 0.45, at: 'left-[25.2%] top-[32.0%]' },
  { key: 'packages', label: 'packages/', x: 0.62, y: 0.45, at: 'left-[74.8%] top-[32.0%]' },
];

/** Parent → child. Particles flow down each branch. */
export const EDGES: [string, string][] = [
  ['root', 'apps'],
  ['root', 'packages'],
  ['root', 'tests'],
  ['apps', 'web'],
  ['apps', 'voice'],
  ['apps', 'mobile'],
  ['apps', 'worker'],
  ['packages', 'core'],
  ['packages', 'adapters'],
  ['packages', 'db'],
  ['packages', 'config'],
];

const GROUP_TINT: Record<Group, number> = { app: 0, package: 1, tests: 2 };

function where(key: string): [number, number] {
  const part = PARTS.find((p) => p.key === key);
  if (part) return [part.x, part.y];
  const branch = BRANCHES.find((b) => b.key === key);
  return branch ? [branch.x, branch.y] : [0, 0];
}

function tintOf(key: string): number {
  const part = PARTS.find((p) => p.key === key);
  return part ? GROUP_TINT[part.group] : key === 'packages' ? 1 : 0;
}

/**
 * Per-point targets. aSKind: 0 = cluster point at A (B = its cluster's centre); 1 = flowing from A to B with phase T;
 * 2 = drifting dust (A.x = angle, A.y = radius). aNode: index into PARTS for that part's points, else −1.
 * aSW: the point's place in its part's hover wheel (angle, radius): a rim, plus one spoke per sub-folder.
 * aSTint: 0 periwinkle (apps), 1 white (packages), 2 ember (tests).
 */
export function structureTargets(count: number) {
  const a = new Float32Array(count * 3);
  const b = new Float32Array(count * 3);
  const t = new Float32Array(count);
  const kind = new Float32Array(count);
  const tint = new Float32Array(count);
  const node = new Float32Array(count).fill(-1);
  const wheel = new Float32Array(count * 2);
  const ball = (r: number): [number, number, number] => {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = Math.cbrt(Math.random());
    return [Math.cos(th) * s * r * k, u * r * k, Math.sin(th) * s * r * k * 0.6];
  };

  // Shares of the points: branch hubs, parts (by size), flowing branches, dust.
  const hubs = Math.floor(count * 0.1);
  const parts = Math.floor(count * 0.42);
  const flows = Math.floor(count * 0.3);
  const weights = PARTS.map((p) => 30 + Math.sqrt(p.files) * 12);
  const total = weights.reduce((sum, w) => sum + w, 0);
  const sizes = weights.map((w) => Math.floor((w / total) * parts));
  let i = 0;

  for (; i < hubs; i += 1) {
    const br = BRANCHES[i % BRANCHES.length]!;
    const [dx, dy, dz] = ball(br.key === 'root' ? 0.13 : 0.09);
    a.set([br.x + dx, br.y + dy, dz], i * 3);
    b.set([br.x, br.y, 0], i * 3);
    tint[i] = tintOf(br.key);
  }
  PARTS.forEach((p, index) => {
    const radius = 0.05 + Math.sqrt(p.files) * 0.009;
    const n = sizes[index] ?? 0;
    for (let k = 0; k < n && i < count; k += 1, i += 1) {
      const [dx, dy, dz] = ball(radius);
      a.set([p.x + dx, p.y + dy, dz], i * 3);
      b.set([p.x, p.y, 0], i * 3);
      tint[i] = GROUP_TINT[p.group];
      node[i] = index;
      // Wheel: 65% on the rim, the rest along the spokes (one per sub-folder).
      if (Math.random() < 0.65) {
        wheel.set([Math.random() * Math.PI * 2, 0.27 + Math.random() * 0.05], i * 2);
      } else {
        const spoke = Math.floor(Math.random() * p.inside.length);
        wheel.set([(spoke / p.inside.length) * Math.PI * 2, 0.04 + Math.random() * 0.23], i * 2);
      }
    }
  });
  const flowEnd = i + flows;
  for (; i < flowEnd && i < count; i += 1) {
    const [from, to] = EDGES[i % EDGES.length]!;
    const [ax, ay] = where(from);
    const [bx, by] = where(to);
    const jitter = () => (Math.random() - 0.5) * 0.02;
    a.set([ax + jitter(), ay + jitter(), 0], i * 3);
    b.set([bx + jitter(), by + jitter(), 0], i * 3);
    t[i] = Math.random();
    kind[i] = 1;
    tint[i] = tintOf(to);
  }
  for (; i < count; i += 1) {
    a.set([Math.random() * Math.PI * 2, 0.4 + Math.sqrt(Math.random()) * 0.95, 0], i * 3);
    kind[i] = 2;
    tint[i] = 0;
  }
  return { a, b, t, kind, tint, node, wheel };
}
