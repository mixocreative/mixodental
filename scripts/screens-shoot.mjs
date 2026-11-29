// Copyright (c) Mixo Creative.

/*
 * PHOTOGRAPH THE STYLE BOOK, AND COMPARE TWO SETS OF PHOTOGRAPHS - the proof a CSS move needs (docs/STEPS.md: a
 * stylesheet split can change which rule wins, and the walk checks behaviour, not looks).
 *
 *   npm run screens                                       writes .stitch/screens/*.html
 *   node scripts/screens-shoot.mjs shoot <dir>            one PNG per page into <dir>
 *   node scripts/screens-shoot.mjs compare <dirA> <dirB>  exit 1 and name every page whose PNG differs
 *
 * Usage for a move: screens + shoot "before", make the move, screens + shoot "after", compare. Byte-identical PNGs
 * from the same headless browser mean the move changed nothing a reader can see. A difference is not automatically a
 * fault - open both PNGs and look - but it is never waved through unseen.
 */
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const [mode, first, second] = process.argv.slice(2);
const SCREENS = resolve('.stitch', 'screens');

if (mode === 'shoot' && first) {
  if (!existsSync(SCREENS)) throw new Error('No style book: run npm run screens first.');
  mkdirSync(first, { recursive: true });
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({ headless: true, args, ...(process.env.WALK_CHROMIUM ? { executablePath: process.env.WALK_CHROMIUM } : {}) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const pages = readdirSync(SCREENS).filter((name) => name.endsWith('.html')).sort();
  for (const name of pages) {
    await page.goto(pathToFileURL(join(SCREENS, name)).href);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: join(first, name.replace(/\.html$/, '.png')), fullPage: true, animations: 'disabled' });
  }
  await browser.close();
  console.log(`${pages.length} pages photographed into ${first}`);
} else if (mode === 'compare' && first && second) {
  const names = readdirSync(first).filter((name) => name.endsWith('.png')).sort();
  const missing = names.filter((name) => !existsSync(join(second, name)));
  const differ = names.filter((name) => existsSync(join(second, name)) && !readFileSync(join(first, name)).equals(readFileSync(join(second, name))));
  console.log(`${names.length} pages compared: ${differ.length} differ, ${missing.length} missing`);
  for (const name of [...differ, ...missing]) console.log(`  ${missing.includes(name) ? 'MISSING' : 'DIFFERS'} ${name}`);
  process.exit(differ.length + missing.length === 0 ? 0 : 1);
} else {
  console.error('usage: node scripts/screens-shoot.mjs shoot <dir> | compare <dirA> <dirB>');
  process.exit(2);
}
