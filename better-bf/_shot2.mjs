// Throwaway screenshot harness for the candy redesign verification.
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';

const URL = process.env.URL || 'http://localhost:5174';
const OUT = '/tmp/shots2';
mkdirSync(OUT, { recursive: true });
const seed = readFileSync('/tmp/bbf_seed.json', 'utf8');

const exe = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1181/chrome-linux/chrome';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const settle = (ms = 700) => page.waitForTimeout(ms);
const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); };
async function clickBtn(name) {
  try { const b = page.getByRole('button', { name }).first(); if (await b.count()) { await b.click(); await settle(650); return true; } } catch {}
  return false;
}
async function route(screen, args = {}) {
  await page.evaluate(({ screen, args }) => {
    history.pushState({ __betterBfRoute: { screen, args, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, { screen, args });
  await settle(800);
}
async function setTheme(name) {
  await page.evaluate((t) => {
    const s = JSON.parse(localStorage.getItem('bbf:state:v1'));
    s.settings.theme = t;
    localStorage.setItem('bbf:state:v1', JSON.stringify(s));
  }, name);
  await page.reload({ waitUntil: 'networkidle' });
  await settle(900);
}

// ── 1) Onboarding flow (cleared state) ──────────────────────────
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.removeItem('bbf:state:v1'));
await page.reload({ waitUntil: 'networkidle' });
await settle(900);
await shot('01-onb-welcome');
await clickBtn('Start');           await shot('02-onb-partnerkind');
await clickBtn('Continue');        await shot('03-onb-theme');
await clickBtn('Continue');        // basics
try { await page.locator('input').first().fill('Mia'); await settle(250); } catch {}
await shot('04-onb-basics');
await clickBtn('Continue');        await shot('05-onb-bio');
await clickBtn('Continue');        await shot('06-onb-likes');

// ── 2) Seed + Home (coral) ──────────────────────────────────────
await page.evaluate((s) => localStorage.setItem('bbf:state:v1', s), seed);
await page.reload({ waitUntil: 'networkidle' });
await settle(1100);
await shot('07-home-top');

// ── 3) Tabs ─────────────────────────────────────────────────────
for (const [label, name] of [['Ideas','08-ideas'], ['Streaks','09-streaks'], ['Journal','10-journal']]) {
  try { const el = page.locator(`[aria-label="${label}"]`).first(); if (await el.count()) { await el.click(); await settle(750); await shot(name); } } catch {}
}

// ── 4) Deep screens via popstate ───────────────────────────────
await route('calendar');     await shot('11-calendar');
await route('settings');     await shot('12-settings');
await route('planDate');     await shot('13-plandate');
await route('profile');      await shot('14-profile');

// ── 5) Dark theme pass ──────────────────────────────────────────
await setTheme('dark');
await route('home');         await shot('15-home-dark');
await route('settings');     await shot('16-settings-dark');
await route('calendar');     await shot('17-calendar-dark');

await browser.close();
console.log('done ->', OUT);
