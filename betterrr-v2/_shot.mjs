// Throwaway screenshot harness for design review. Not part of the app.
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5180';
const OUT = '/tmp/v2shots';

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
    { id: 'mem_2', date: '2026-05-30', title: 'Sunset picnic', note: 'Golden hour hit different. Brought the good cheese.', icon: '🧺' },
  ],
  settings: { accent: 'raspberry', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

const route = (screen, args = {}) => `
  history.pushState({ __betterBfRoute: { screen: '${screen}', args: ${JSON.stringify(args)}, depth: 1 } }, '', location.href);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
`;

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

// fresh onboarding
await page.goto(URL);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/00-onboarding.png` });

// seeded app
await page.evaluate((seed) => localStorage.setItem('bbf:state:v2', JSON.stringify(seed)), SEED);
await page.goto(URL);
await page.waitForTimeout(1500);

// mark some completions for streak/progress flavor (ids exist only post-generation)
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  const now = Date.now();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const past = (s.schedule?.small || []).filter(i => new Date(i.date) <= today);
  past.slice(0, 4).forEach(i => { s.completions[i.id] = { done: true, at: now }; });
  // fake two prior streak weeks by backdating two synthetic small items
  const wk = 7 * 86400000;
  const dk = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const m1 = new Date(today.getTime() - wk), m2 = new Date(today.getTime() - 2 * wk);
  s.schedule.small.push({ id: `sm_${m1.getTime()}`, ideaId: s.schedule.small[0]?.ideaId, date: dk(m1) });
  s.schedule.small.push({ id: `sm_${m2.getTime()}`, ideaId: s.schedule.small[0]?.ideaId, date: dk(m2) });
  s.completions[`sm_${m1.getTime()}`] = { done: true, at: now };
  s.completions[`sm_${m2.getTime()}`] = { done: true, at: now };
  if (s.schedule?.big?.checklist) s.schedule.big.checklist = s.schedule.big.checklist.map((c, i) => ({ ...c, done: i < 2 }));
  localStorage.setItem('bbf:state:v2', JSON.stringify(s));
});
await page.goto(URL);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/01-home.png` });

const screens = [
  ['calendar', {}, '02-calendar'],
  ['ideas', {}, '03-ideas'],
  ['streaks', {}, '04-streaks'],
  ['you', {}, '05-you'],
  ['memories', {}, '06-memories'],
  ['plan', {}, '07-plan'],
];
for (const [s, a, name] of screens) {
  await page.evaluate(route(s, a));
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

// big-date detail + special need live ids
const ids = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  return { big: s.schedule?.big?.id };
});
if (ids.big) {
  await page.evaluate(route('detail', { sid: ids.big, kind: 'big' }));
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/08-detail-big.png` });
}
await page.evaluate(route('special', { eventId: 'bday_2026', kind: 'birthday' }));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/09-special.png` });

await browser.close();
console.log('done');
