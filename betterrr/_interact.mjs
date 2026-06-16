// Throwaway interaction check: toast+undo, completion states, tab hops,
// console errors. Run from the betterrr dir; shots land in /tmp/v3interact.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'fs';

const URL = process.env.URL || 'http://localhost:5190';
const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const OUT = '/tmp/v3interact';
mkdirSync(OUT, { recursive: true });

// reuse _shot.mjs's seed literal so the demo profile stays in sync
const src = readFileSync('./_shot.mjs', 'utf8');
const seedSrc = src.slice(src.indexOf('const seed = {') + 13, src.indexOf('};\n') + 1);
const seed = eval(`(${seedSrc})`);

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));

await page.goto(URL);
await page.evaluate((s) => localStorage.setItem('bbf:state:v3', JSON.stringify(s)), seed);
await page.reload();
await page.waitForTimeout(1600);

// 1. complete today's little thing from the hero (if scheduled today) or the strip
const didBtn = page.locator('button', { hasText: 'Did it' }).first();
if (await didBtn.count()) {
  await didBtn.click();
} else {
  await page.locator('.card.tap .iconbtn.faint').first().click();
}
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/1-toast.png` });

// 2. undo from the toast
const undoBtn = page.locator('.toast button');
if (await undoBtn.count()) {
  await undoBtn.click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/2-undone.png` });
}

// 3. complete again, let the toast die, see the done states
if (await didBtn.count()) await didBtn.click();
else await page.locator('.card.tap .iconbtn.faint').first().click();
await page.waitForTimeout(4200);
await page.screenshot({ path: `${OUT}/3-done-states.png` });

// 4. hop through every tab (exercises view transitions + dock thumb)
for (const tab of ['Calendar', 'Ideas', 'Streak', 'Profile', 'Home']) {
  await page.locator(`.dock button[aria-label="${tab}"]`).click();
  await page.waitForTimeout(520);
}
await page.screenshot({ path: `${OUT}/4-back-home.png` });

// 5. hide an idea on Ideas → toast with undo
await page.locator('.dock button[aria-label="Ideas"]').click();
await page.waitForTimeout(700);
await page.locator('.card .iconbtn.faint').first().click();
await page.waitForTimeout(450);
await page.screenshot({ path: `${OUT}/5-ideas-hide-toast.png` });

// 6. You hero (pencil button contrast fix)
await page.locator('.dock button[aria-label="Profile"]').click();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/6-you.png` });

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
