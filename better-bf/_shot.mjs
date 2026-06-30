// Throwaway screenshot harness. Usage: node _shot.mjs
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const URL = process.env.URL || 'http://localhost:5173';
const OUT = '/tmp/shots';
mkdirSync(OUT, { recursive: true });
const seed = readFileSync('/tmp/bbf_seed.json', 'utf8');

const exe = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux/chrome';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

async function settle(ms = 700) { await page.waitForTimeout(ms); }
async function shot(name) { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); }
async function scrollInner(px) {
  await page.evaluate((y) => {
    const els = [...document.querySelectorAll('*')].filter(e => {
      const s = getComputedStyle(e);
      return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 20;
    }).sort((a, b) => b.scrollHeight - a.scrollHeight);
    if (els[0]) els[0].scrollTop = y;
  }, px);
}
async function tab(label) {
  const el = page.locator(`[aria-label="${label}"]`).first();
  if (await el.count()) { await el.click(); await settle(); return true; }
  return false;
}

// 1) Onboarding (no seed)
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.removeItem('bbf:state:v1'));
await page.reload({ waitUntil: 'networkidle' });
await settle(900);
await shot('01-onboarding');

// 2) Seed + Home
await page.evaluate((s) => localStorage.setItem('bbf:state:v1', s), seed);
await page.reload({ waitUntil: 'networkidle' });
await settle(1100);
await shot('02-home-top');
await scrollInner(420); await settle(500); await shot('03-home-mid');
await scrollInner(900); await settle(500); await shot('04-home-low');
await scrollInner(0); await settle(300);

// 3) Tabs
for (const [label, name] of [['Ideas','05-ideas'], ['Streaks','06-streaks'], ['Her','07-profile'], ['Journal','08-journal']]) {
  const ok = await tab(label);
  if (ok) await shot(name); else console.log('tab not found:', label);
}

await browser.close();
console.log('done ->', OUT);
