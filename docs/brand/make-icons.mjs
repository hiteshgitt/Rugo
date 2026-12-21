// Builds the Expo app's icons from the official Rugo mark (docs/brand/rugo-icon-*.svg).
// Run from the repo root: node docs/brand/make-icons.mjs apps/mobile/assets docs/brand
// Needs sharp, which Next.js (in apps/web) already installs.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const fromWeb = createRequire(resolve('apps/web/package.json'));
const sharp = createRequire(fromWeb.resolve('next'))('sharp');

const [assets = 'apps/mobile/assets', brand = 'docs/brand'] = process.argv.slice(2);
mkdirSync(assets, { recursive: true });

// The mark exactly as in the logo pack: its outline spans x 8–342, y 0–341.
const PATH = `M66 0 H251 C301 0 342 41 342 91 C342 141 301 182 251 182 C225 182 204 171 188 151 L91 31
  C78 15 58 13 44 26 C30 39 32 59 48 72 L165 161 C180 173 190 192 190 213 V250
  C190 300 149 341 99 341 C49 341 8 300 8 250 V66 C8 30 30 0 66 0 Z`;
const ORANGE = '#FF4B2B';
/** The mark's colour (was black in the logo pack; #8A96FF since 2026-12-21). */
const MARK = '#8A96FF';
const WHITE = '#FFFFFF';
const BOX = { x: 8, y: 0, w: 336, h: 341 };

/** A square PNG of `size` px: the mark at `scale` of it, centred, on `bg` (null = transparent). */
function icon(size, scale, bg, mark = MARK, dot = ORANGE) {
  const k = (size * scale) / Math.max(BOX.w, BOX.h);
  const tx = (size - BOX.w * k) / 2 - BOX.x * k;
  const ty = (size - BOX.h * k) / 2 - BOX.y * k;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : ''}
    <g transform="translate(${tx} ${ty}) scale(${k})"><path fill="${mark}" d="${PATH}"/><circle cx="278" cy="275" r="66" fill="${dot}"/></g></svg>`;
  return sharp(Buffer.from(svg)).png();
}

// Full icon (Play Store, older launchers): the #8A96FF mark on a white tile.
await icon(1024, 0.64, WHITE).toFile(`${assets}/icon.png`);
// Adaptive icon: launchers crop to the middle 66%, so the mark stays well inside it.
await icon(512, 0.52, null).toFile(`${assets}/android-icon-foreground.png`);
await icon(512, 0, WHITE).toFile(`${assets}/android-icon-background.png`);
// Monochrome (Android themed icons): one colour, the dot kept as its own shape.
await icon(432, 0.52, null, '#FFFFFF', '#FFFFFF').toFile(`${assets}/android-icon-monochrome.png`);
// Splash: the #8A96FF mark on the app's black splash background (the app's screens are dark).
await icon(1024, 0.6, null).toFile(`${assets}/splash-icon.png`);
await icon(48, 0.8, WHITE).toFile(`${assets}/favicon.png`);
// Play Store listing icon: 512×512, no transparency.
await icon(512, 0.64, WHITE).flatten({ background: WHITE }).toFile(`${brand}/play-store-icon-512.png`);
console.log('icons written');
