// Throwaway: capture Sorbet (light) screens + one Glowberry (dark) regression shot.
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5180';
const OUT = '/tmp/v2theme';

const SEED = {
  onboarded: true,
  profile: {
    partnerName: 'Mia', userName: 'Dev', partnerKind: 'girlfriend',
    birthday: '1999-07-02', anniversary: '2023-09-16', city: 'Warsaw',
    loveLanguages: ['Quality time', 'Acts of service'],
    categories: {
      Food: { loves: ['Italian pasta', 'Sushi', 'Ramen'], likes: ['Thai'], dislikes: ['Oysters'] },
      Activities: { loves: ['Pottery', 'Hiking', 'Picnics'], likes: [], dislikes: [] },
      Gaming: { loves: [], likes: [], dislikes: [] },
      Anime: { loves: ['Ghibli'], likes: [], dislikes: [] },
      Movies: { loves: ['A24'], likes: [], dislikes: [] },
      Music: { loves: ['Live jazz'], likes: [], dislikes: [] },
      Places: { loves: ['Flower markets', 'Bookstores'], likes: [], dislikes: [] },
      Gifts: { loves: ['Fresh flowers', 'Handwritten notes'], likes: [], dislikes: [] },
      Vibes: { loves: ['Golden hour', 'Quiet nights in'], likes: [], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [], favorites: [], schedule: null, nextSchedule: null,
  completions: {}, specialPlans: {}, plannedDates: [], memories: [
    { id: 'mem_1', date: '2026-05-23', title: 'Pottery class + pasta', note: 'She kept the lopsided bowl. Named it Gerald.', icon: '🏺' },
  ],
  settings: { accent: 'raspberry', theme: 'light', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

const route = (screen, args = {}) => `
  history.pushState({ __betterBfRoute: { screen: '${screen}', args: ${JSON.stringify(args)}, depth: 1 } }, '', location.href);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
`;

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

await page.goto(URL);
await page.evaluate((seed) => localStorage.setItem('bbf:state:v2', JSON.stringify(seed)), SEED);
await page.goto(URL);
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/light-01-home.png` });

for (const [s, name] of [['calendar', 'light-02-calendar'], ['ideas', 'light-03-ideas'], ['streaks', 'light-04-streaks'], ['you', 'light-05-you']]) {
  await page.evaluate(route(s));
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

// onboarding in light (theme persists in storage but state resets → dark default; force class to preview)
// detail sheet-ish screen: big date detail
const big = await page.evaluate(() => JSON.parse(localStorage.getItem('bbf:state:v2'))?.schedule?.big?.id);
if (big) {
  await page.evaluate(route('detail', { sid: big, kind: 'big' }));
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/light-06-detail.png` });
}

// dark regression: flip theme via storage, reload, shoot home + you
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  s.settings.theme = 'dark';
  localStorage.setItem('bbf:state:v2', JSON.stringify(s));
});
await page.goto(URL);
await page.waitForTimeout(1400);
await page.screenshot({ path: `${OUT}/dark-01-home.png` });
await page.evaluate(route('you'));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/dark-02-you.png` });

await browser.close();
console.log('done');
