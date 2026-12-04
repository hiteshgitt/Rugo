import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HI, MR } from '../../apps/mobile/src/strings';

/** Every t('…') in the app's screens, plus labels translated from tables (t(label), t(stateLabel(…))). */
function screenText(): string[] {
  const files: string[] = [];
  const walk = (dir: string) =>
    readdirSync(dir).forEach((f) => {
      const path = join(dir, f);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.tsx')) files.push(path);
    });
  ['apps/mobile/app', 'apps/mobile/src'].forEach(walk);
  const keys = new Set<string>();
  for (const file of files)
    for (const m of readFileSync(file, 'utf8').matchAll(
      /\bt\(\s*(?:[\w.]+\s*\?\s*)?'((?:[^'\\]|\\.)*)'(?:\s*:\s*'((?:[^'\\]|\\.)*)')?/g,
    ))
      [m[1], m[2]].forEach((k) => k && keys.add(k));
  // Labels kept in tables and translated where shown.
  const tables: [string, string, RegExp, string?][] = [
    ['apps/mobile/src/ui.tsx', 'STATE_LABELS', /:\s*'([^']+)'/g],
    ['apps/mobile/src/ui.tsx', 'NOTED_LABELS', /:\s*'([^']+)'/g],
    ['apps/mobile/app/requests/[id].tsx', 'FIELDS', /:\s*'([^']+)'/g],
    ['apps/mobile/app/home.tsx', 'QUICK_ASKS', /label:\s*'([^']+)'/g],
    ['apps/mobile/src/call-card.tsx', 'const FROM', /:\s*'([^']+)'/g],
    ['apps/mobile/app/profile.tsx', "['provider_contact'", /'([^']+)'/g, 'as const'],
  ];
  for (const [file, start, pattern, end = '\n\n'] of tables) {
    const text = readFileSync(file, 'utf8');
    const from = text.indexOf(start);
    expect(from, `${start} in ${file}`).toBeGreaterThan(-1);
    const block = text.slice(from, text.indexOf(end, from));
    for (const m of block.matchAll(pattern))
      if (m[1] && !['provider_contact', 'messaging'].includes(m[1])) keys.add(m[1]);
  }
  return [...keys];
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('app text in Marathi and Hindi', () => {
  it('translates every phrase the screens use', () => {
    const keys = screenText();
    expect(keys.length).toBeGreaterThan(150);
    expect(keys.filter((k) => !(k in HI))).toEqual([]);
    expect(keys.filter((k) => !(k in MR))).toEqual([]);
  });
  it('has the same phrases in both languages, each keeping its {placeholders}', () => {
    expect(Object.keys(MR).sort()).toEqual(Object.keys(HI).sort());
    for (const [english, text] of [...Object.entries(HI), ...Object.entries(MR)])
      expect(placeholders(text), `${english} → ${text}`).toEqual(placeholders(english));
  });
});
