// Throwaway screenshot harness for betterrr-v3 (gumdrop). Seeds an onboarded
// profile (schedule auto-generates on load), then walks every screen via the
// __betterBfRoute popstate contract.
import { chromium } from 'playwright-core';

const URL = process.env.URL || 'http://localhost:5190';
const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const OUT = '/tmp/v3shots';

const seed = {
  onboarded: true,
  profile: {
    partnerName: 'Mia', userName: 'Theo', partnerKind: 'girlfriend',
    birthday: '1999-07-03', anniversary: '2023-06-21', city: 'Lisbon',
    bio: 'Plant mom, matcha snob, cries at studio ghibli.',
    loveLanguages: ['Quality time', 'Acts of service'],
    categories: {
      Food: { loves: ['Sushi', 'Ramen', 'Matcha'], likes: ['Tacos'], dislikes: [] },
      Activities: { loves: ['Hiking', 'Picnics'], likes: ['Bowling'], dislikes: [] },
      Gaming: { loves: [], likes: [], dislikes: [] },
      Anime: { loves: ['Studio Ghibli'], likes: [], dislikes: [] },
      Movies: { loves: [], likes: ['A24'], dislikes: [] },
      Music: { loves: ['Indie'], likes: [], dislikes: [] },
      Places: { loves: ['Beach'], likes: [], dislikes: [] },
      Gifts: { loves: ['Flowers', 'Plants'], likes: [], dislikes: [] },
      Vibes: { loves: ['Cozy'], likes: [], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [], favorites: [], schedule: null, nextSchedule: null,
  completions: {}, specialPlans: {}, plannedDates: [
    { id: 'pd_1', title: 'Rooftop sunset drinks', date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), time: '19:00', place: 'Park Bar', notes: 'Golden hour!', icon: '🌅', checklist: [{ label: 'Reserve table', done: true }, { label: 'Charge camera', done: false }] },
  ],
  memories: [
    { id: 'mem_1', date: '2026-05-18', title: 'Picnic by the river', note: 'She laughed so hard the ducks left.', icon: '🧺' },
    { id: 'mem_2', date: '2026-04-02', title: 'Ramen crawl', note: 'Three bowls. No regrets.', icon: '🍜' },
  ],
  settings: { accent: 'plum', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

const routes = [
  ['home', {}],
  ['calendar', {}],
  ['ideas', {}],
  ['streaks', {}],
  ['you', {}],
  ['plan', {}],
  ['memories', {}],
  ['special', { kind: 'birthday' }],
];

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

await page.goto(URL);
await page.evaluate((s) => localStorage.setItem('bbf:state:v3', JSON.stringify(s)), seed);
await page.reload();
await page.waitForTimeout(1600);

import { mkdirSync } from 'fs';
mkdirSync(OUT, { recursive: true });

await page.screenshot({ path: `${OUT}/00-home.png` });

for (const [screen, args] of routes.slice(1)) {
  await page.evaluate(([s, a]) => {
    history.pushState({ __betterBfRoute: { screen: s, args: a, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, [screen, args]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${screen}.png` });
}

// detail of the big date + a small gesture
const ids = await page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem('bbf:state:v3'));
  return { big: st.schedule?.big?.id, small: st.schedule?.small?.[0]?.id };
});
for (const [name, sid, kind] of [['detail-big', ids.big, 'big'], ['detail-small', ids.small, 'small']]) {
  if (!sid) continue;
  await page.evaluate(([s, k]) => {
    history.pushState({ __betterBfRoute: { screen: 'detail', args: { sid: s, kind: k }, depth: 1 } }, '', location.href);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, [sid, kind]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

// onboarding welcome (fresh state)
await page.evaluate(() => localStorage.removeItem('bbf:state:v3'));
await page.reload();
await page.waitForTimeout(1400);
await page.screenshot({ path: `${OUT}/onboarding.png` });

await browser.close();
console.log('done');
