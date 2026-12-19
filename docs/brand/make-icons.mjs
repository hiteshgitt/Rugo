// Rugo mark: white rounded square, a black diagonal channel running into a cut-out, a red dot in the cut-out.
// Drawn on a 100-unit grid and exported to every size the Expo app needs.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire('/var/www/html/rugo/package.json');
const sharp = require('/var/www/html/rugo/node_modules/.pnpm/sharp@0.35.5_@types+node@24.19.4/node_modules/sharp');

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const RED = '#F2492F';
const INK = '#000000';

/** The mark in a 100×100 box; `white` and `red` set its two colours. */
const mark = (white, red, id) => `
  <defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
    <rect width="100" height="100" fill="#fff"/>
    <line x1="26" y1="24" x2="84" y2="84" stroke="#000" stroke-width="15" stroke-linecap="round"/>
    <circle cx="84" cy="84" r="24.5" fill="#000"/>
  </mask></defs>
  <rect width="100" height="100" rx="22" fill="${white}" mask="url(#${id})"/>
  <circle cx="84" cy="84" r="18" fill="${red}"/>`;

/** An SVG of `size` px with the mark at `scale` of it, centred, on `bg` (null = transparent). */
const svg = (size, scale, bg, white = '#FFFFFF', red = RED) => {
  const m = size * scale;
  const o = (size - m) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : ''}
    <g transform="translate(${o} ${o}) scale(${m / 100})">${mark(white, red, 'm')}</g></svg>`;
};

const files = {
  // Full icon (Play Store, older launchers): black tile, mark at 62%.
  'icon.png': svg(1024, 0.62, INK),
  // Adaptive icon: launchers crop to the middle 66%, so the mark stays inside it.
  'android-icon-foreground.png': svg(512, 0.5, null),
  'android-icon-background.png': svg(512, 0, INK),
  // Monochrome (themed icons): one colour, the dot kept as its own shape.
  'android-icon-monochrome.png': svg(432, 0.5, null, '#FFFFFF', '#FFFFFF'),
  'splash-icon.png': svg(1024, 0.5, null),
  'favicon.png': svg(48, 0.8, INK),
};
for (const [name, s] of Object.entries(files)) {
  if (name === 'android-icon-background.png') {
    await sharp({ create: { width: 512, height: 512, channels: 4, background: INK } }).png().toFile(`${OUT}/${name}`);
    continue;
  }
  await sharp(Buffer.from(s)).png().toFile(`${OUT}/${name}`);
}
writeFileSync(`${OUT}/rugo-mark.svg`, svg(1024, 1, null));
// Play Store listing icon: 512×512, no transparency.
await sharp(Buffer.from(svg(512, 0.62, INK))).flatten({ background: INK }).png().toFile(`${OUT}/play-store-icon-512.png`);
console.log('done');
