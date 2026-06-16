// Throwaway: verify the candy-set palettes — seed, then shoot You (picker)
// and Home for each palette, plus a couple of ink combos.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'fs';

const URL = process.env.URL || 'http://localhost:5190';
const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const OUT = '/tmp/palshots';
mkdirSync(OUT, { recursive: true });

// steal _shot.mjs's seed literal
const src = readFileSync(new globalThis.URL('./_shot.mjs', import.meta.url), 'utf8');
const seed = eval('(' + src.slice(src.indexOf('const seed = {') + 13, src.indexOf('};\n') + 1) + ')');

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

await page.goto(URL);
await page.evaluate((s) => localStorage.setItem('bbf:state:v3', JSON.stringify(s)), seed);
await page.reload();
await page.waitForTimeout(1500);

const goTo = (screen, args = {}) => page.evaluate(([s, a]) => {
  history.pushState({ __betterBfRoute: { screen: s, args: a, depth: 1 } }, '', location.href);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
}, [screen, args]);

const setLook = (palette, accent) => page.evaluate(([p, a]) => {
  const st = JSON.parse(localStorage.getItem('bbf:state:v3'));
  st.settings.palette = p; st.settings.accent = a;
  localStorage.setItem('bbf:state:v3', JSON.stringify(st));
}, [palette, accent]);

const combos = [
  ['gumdrop', 'plum'],
  ['sunset', 'cocoa'],
  ['lagoon', 'blueberry'],
  ['matcha', 'spruce'],
  ['taffy', 'cherry'],
  ['moonmilk', 'licorice'],
];

for (const [pal, ink] of combos) {
  await setLook(pal, ink);
  await page.reload();
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/${pal}-home.png` });
  await goTo('you');
  await page.waitForTimeout(800);
  // scroll the picker into view
  await page.evaluate(() => {
    const els = document.querySelectorAll('.palgrid');
    els[0]?.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${pal}-you.png` });
  await goTo('calendar');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${pal}-calendar.png` });
}

await browser.close();
console.log('done');
