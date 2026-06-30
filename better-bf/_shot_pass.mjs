// Throwaway harness — Home in scroll segments + tab screens, light + dark.
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const URL = process.env.URL || 'http://localhost:5174';
const OUT = process.env.OUT || '/tmp/shots_before';
mkdirSync(OUT, { recursive: true });
const seed = JSON.parse(readFileSync('/tmp/bbf_seed.json', 'utf8'));

const exe = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const settle = (ms = 900) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log('shot', name));
const scrollHome = async (y) => {
  await page.evaluate((top) => {
    const els = [...document.querySelectorAll('*')].filter(e => {
      const s = getComputedStyle(e);
      return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 20;
    }).sort((a, b) => b.scrollHeight - a.scrollHeight);
    if (els[0]) els[0].scrollTop = top;
  }, y);
  await settle(400);
};
const route = async (screen, args = {}) => {
  await page.evaluate(({ screen, args }) => {
    history.pushState({ __betterBfRoute: { screen, args, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, { screen, args });
  await settle();
};

async function loadSeed(s) {
  if (page.url() === 'about:blank') await page.goto(URL, { waitUntil: 'networkidle' });
  await page.evaluate((j) => localStorage.setItem('bbf:state:v1', j), JSON.stringify(s));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.reload({ waitUntil: 'networkidle' });
  await settle(1100);
}

await loadSeed(seed);
await shot('01-home-top');
await scrollHome(700);  await shot('02-home-mid');
await scrollHome(1400); await shot('03-home-mid2');
await scrollHome(99999); await shot('04-home-bottom');
await route('ideas_small'); await shot('05-ideas');
await route('streaks');     await shot('06-streaks');

const darkSeed = { ...seed, settings: { ...seed.settings, theme: 'dark' } };
await loadSeed(darkSeed);
await shot('10-home-dark');
await scrollHome(900); await shot('11-home-dark-mid');

await browser.close();
console.log('done ->', OUT);
