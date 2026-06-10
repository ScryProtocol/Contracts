// Throwaway screenshot harness — seeds a profile, cooks a plan via the real
// UI, then drives every screen via the popstate route contract.
import { chromium } from 'playwright-core';
import fs from 'fs';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5180';
const OUT = '_shots';
fs.mkdirSync(OUT, { recursive: true });

const SEED = {
  onboarded: true,
  profile: {
    partnerName: 'Mia', userName: 'Dev', partnerKind: 'girlfriend',
    birthday: '1999-07-02', anniversary: '2023-09-14', city: 'Lisbon',
    bio: 'Plant mom, matcha gremlin, will cry at a good sunset.',
    loveLanguages: ['Quality time', 'Acts of service'],
    categories: {
      Food:       { loves: ['Italian', 'Sushi', 'Matcha', 'Pastries'], likes: ['Thai', 'Tacos', 'Coffee'], dislikes: ['Spicy'] },
      Activities: { loves: ['Picnics', 'Hiking', 'Museums'], likes: ['Karaoke', 'Board games'], dislikes: [] },
      Gaming:     { loves: [], likes: ['Cozy games'], dislikes: [] },
      Anime:      { loves: ['Ghibli'], likes: [], dislikes: [] },
      Movies:     { loves: ['A24'], likes: ['Rom-coms'], dislikes: ['Horror'] },
      Music:      { loves: ['Live music', 'Jazz'], likes: ['Indie'], dislikes: [] },
      Places:     { loves: ['Beach days', 'Botanical gardens'], likes: ['Rooftops'], dislikes: [] },
      Gifts:      { loves: ['Flowers', 'Handwritten notes'], likes: ['Candles'], dislikes: [] },
      Vibes:      { loves: ['Golden hour', 'Cozy'], likes: ['Spontaneous'], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [], favorites: [], schedule: null, nextSchedule: null,
  completions: {}, bigChecklist: {}, biweeklyChecklist: {},
  specialPlans: {}, plannedDates: [
    { id: 'pd_1', title: 'Rooftop sunset drinks', date: addDays(4), time: '19:30', place: 'Park Bar', notes: 'She mentioned this place twice.', icon: '🌅', checklist: [] },
  ],
  memories: [
    { id: 'mem_a', ts: 1, date: addDays(-9), title: 'Candlelit picnic in the park', icon: '🧺', kind: 'big', note: 'She kept the cork.' },
    { id: 'mem_b', ts: 2, date: addDays(-4), title: 'Left a note in her tote bag', icon: '💌', kind: 'small', note: '' },
  ],
  settings: { accent: 'guava', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

function addDays(n) {
  const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const route = (page, screen, args = {}) => page.evaluate(([screen, args]) => {
  window.history.pushState({ __betterBfRoute: { screen, args, depth: 1 } }, '', window.location.href);
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
}, [screen, args]);

const shot = async (page, name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('📸', name);
};

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

// ── onboarding (fresh, no state) ────────────────────────────
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await shot(page, '00-onboarding-welcome');
await page.click('text=let\'s gooo');
await shot(page, '01-onboarding-names');

// ── seeded app ──────────────────────────────────────────────
await page.evaluate(seed => localStorage.setItem('bbf:state:v2', JSON.stringify(seed)), SEED);
await page.reload();
await page.waitForTimeout(600);

// cook the plan through the real button
const cook = page.locator('text=cook this month');
if (await cook.count()) { await cook.click(); await page.waitForTimeout(800); }
await shot(page, '10-home');

// scroll home lower half
await page.evaluate(() => document.querySelector('.scroll')?.scrollTo({ top: 9999 }));
await shot(page, '11-home-lower');

// complete today's small thing → burst
const did = page.locator('text=did it ✓');
if (await did.count()) {
  await page.evaluate(() => document.querySelector('.scroll')?.scrollTo({ top: 0 }));
  await did.first().click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${OUT}/12-home-burst.png` });
  console.log('📸 12-home-burst');
}

// detail of the big date
const state = await page.evaluate(() => JSON.parse(localStorage.getItem('bbf:state:v2')));
await route(page, 'detail', { itemId: state.schedule.big.id });
await shot(page, '20-detail-big');

await route(page, 'swap', { itemId: state.schedule.big.id });
await shot(page, '21-swap');

// special (birthday)
const bdayYear = new Date().getFullYear() + (new Date() > new Date(new Date().getFullYear(), 6, 2) ? 1 : 0);
await route(page, 'special', { eventId: `bday_${bdayYear}` });
await shot(page, '22-special');
// pick a plan
const pickBtn = page.locator('text=pick the plan');
if (await pickBtn.count()) {
  await pickBtn.click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/23-special-picker.png` }); console.log('📸 23-special-picker');
  await page.locator('.sheet .row').first().click();
  await shot(page, '24-special-locked');
}

await route(page, 'plan', {});
await shot(page, '25-plan');

await route(page, 'streaks', {});
await shot(page, '26-streaks');

// tabs
for (const tab of ['calendar', 'ideas', 'memories', 'you']) {
  await page.goto(URL); await page.waitForTimeout(500);
  await route(page, tab, {});
  await shot(page, `3x-${tab}`);
}

// flavor swap (ube) on you screen
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  s.settings.accent = 'ube';
  localStorage.setItem('bbf:state:v2', JSON.stringify(s));
});
await page.goto(URL); await page.waitForTimeout(600);
await shot(page, '40-home-ube');

await browser.close();
console.log('done');
