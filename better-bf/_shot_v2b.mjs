// Throwaway: remaining v2 shots (dark, onboarding, home re-check).
import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1181/chrome-linux/chrome';
const URL = process.env.URL || 'http://localhost:5173';
const OUT = '/tmp/v2shots';

const seed = JSON.parse(fs.readFileSync('/tmp/bbf_seed.json', 'utf8'));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

async function go(screen, args = {}) {
  await page.evaluate(({ screen, args }) => {
    history.pushState({ __betterBfRoute: { screen, args, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, { screen, args });
  await page.waitForTimeout(900);
}
async function shot(name) { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log(name); }

// Home light re-check after headline fix
await page.goto(URL);
await page.evaluate((s) => localStorage.setItem('bbf:state:v1', JSON.stringify(s)), seed);
await page.reload(); await page.waitForTimeout(2400);
await shot('01-home');

// Dark
await page.evaluate((s) => {
  const st = JSON.parse(JSON.stringify(s));
  st.settings.theme = 'dark';
  localStorage.setItem('bbf:state:v1', JSON.stringify(st));
}, seed);
await page.reload(); await page.waitForTimeout(2200);
await shot('12-home-dark');
await go('settings'); await shot('13-settings-dark');
await go('streaks'); await shot('15-streaks-dark');

// Onboarding fresh
await page.evaluate(() => localStorage.removeItem('bbf:state:v1'));
await page.reload(); await page.waitForTimeout(2200);
await shot('14-onboarding');

await browser.close();
