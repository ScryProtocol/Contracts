// Throwaway screenshot harness for the jelly redesign — deep screens + dark.
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const URL = process.env.URL || 'http://localhost:5173';
const OUT = '/tmp/shots2';
mkdirSync(OUT, { recursive: true });
const seed = JSON.parse(readFileSync('/tmp/bbf_seed.json', 'utf8'));

const exe = process.env.CHROME;
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const settle = (ms = 800) => page.waitForTimeout(ms);
const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); };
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
  await settle(1000);
}

await loadSeed(seed);
const smallId = seed.schedule.small[0].id;
const bigId = seed.schedule.big.id;

await shot('10-home-light');
await route('calendar');            await shot('11-calendar');
await route('bigdate');             await shot('12-bigdate');
await route('planDate');            await shot('13-plandate');
await route('planAI');              await shot('14-planai');
await route('settings');            await shot('15-settings');
await route('smallDetail', { id: smallId }); await shot('16-detail');
await route('specialEvent');        await shot('17-special');

// dark theme
const darkSeed = { ...seed, theme: 'dark' };
await loadSeed(darkSeed);
await shot('20-home-dark');
await route('calendar');            await shot('21-calendar-dark');
await route('settings');            await shot('22-settings-dark');
await page.evaluate(() => {
  const els = [...document.querySelectorAll('*')].filter(e => {
    const s = getComputedStyle(e);
    return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 20;
  }).sort((a, b) => b.scrollHeight - a.scrollHeight);
  if (els[0]) els[0].scrollTop = 600;
});
await settle(500); await shot('23-settings-dark-scroll');

await browser.close();
console.log('done ->', OUT);
