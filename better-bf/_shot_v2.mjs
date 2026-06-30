// Throwaway: screenshot the v2 jelly design across screens.
import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5173';
const OUT = '/tmp/v2shots';
fs.mkdirSync(OUT, { recursive: true });

const seed = JSON.parse(fs.readFileSync('/tmp/bbf_seed.json', 'utf8'));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

await page.goto(URL);
await page.evaluate((s) => localStorage.setItem('bbf:state:v1', JSON.stringify(s)), seed);
await page.reload();
await page.waitForTimeout(2500);

async function go(screen, args = {}) {
  await page.evaluate(({ screen, args }) => {
    history.pushState({ __betterBfRoute: { screen, args, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, { screen, args });
  await page.waitForTimeout(900);
}

async function shot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(name);
}

// Home top + scrolled
await go('home'); await page.waitForTimeout(800);
await shot('01-home');
await page.evaluate(() => {
  const els = [...document.querySelectorAll('div')].filter(d => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === 'auto');
  if (els[0]) els[0].scrollTop = els[0].scrollHeight;
});
await page.waitForTimeout(600);
await shot('02-home-bottom');

const ids = {
  small: seed.schedule?.small?.[0]?.id,
  biweekly: seed.schedule?.biweekly?.[0]?.id,
};

await go('ideas_small'); await shot('03-ideas');
await go('streaks'); await shot('04-streaks');
await go('profile'); await shot('05-profile');
await go('journal'); await shot('06-journal');
await go('calendar'); await shot('07-calendar');
await go('bigdate'); await shot('08-bigdate');
if (ids.small) { await go('smallDetail', { id: ids.small }); await shot('09-smalldetail'); }
await go('settings'); await shot('10-settings');
await go('planDate'); await shot('11-plandate');

// Dark theme
await page.evaluate((s) => {
  const st = JSON.parse(JSON.stringify(s));
  st.settings.theme = 'dark';
  localStorage.setItem('bbf:state:v1', JSON.stringify(st));
}, seed);
await page.reload(); await page.waitForTimeout(2200);
await shot('12-home-dark');
await go('settings'); await shot('13-settings-dark');

// Onboarding (fresh state)
await page.evaluate(() => localStorage.removeItem('bbf:state:v1'));
await page.reload(); await page.waitForTimeout(2200);
await shot('14-onboarding');

await browser.close();
