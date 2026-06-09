// Throwaway verify harness for the Detail/Memories upgrades. Not part of the app.
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5180';
const OUT = '/tmp/v2verify';
import { mkdirSync } from 'fs';
mkdirSync(OUT, { recursive: true });

const SEED = {
  onboarded: true,
  profile: {
    partnerName: 'Mia', userName: 'Dev', partnerKind: 'girlfriend',
    birthday: '1999-07-02', anniversary: '2023-09-16', city: 'Warsaw',
    loveLanguages: ['Quality time', 'Acts of service'],
    categories: {
      Food: { loves: ['Italian pasta', 'Sushi', 'Ramen'], likes: ['Thai'], dislikes: ['Oysters'] },
      Activities: { loves: ['Pottery', 'Hiking', 'Picnics'], likes: [], dislikes: [] },
      Music: { loves: ['Live jazz'], likes: [], dislikes: [] },
      Places: { loves: ['Flower markets', 'Bookstores'], likes: [], dislikes: [] },
      Vibes: { loves: ['Golden hour', 'Quiet nights in'], likes: [], dislikes: [] },
    },
  },
  customIdeas: { big: [], biweekly: [], small: [] },
  blacklist: [], favorites: [], schedule: null, nextSchedule: null,
  completions: {}, specialPlans: {}, plannedDates: [], memories: [
    { id: 'mem_1', date: '2026-05-23', title: 'Pottery class + pasta', note: 'She kept the lopsided bowl. Named it Gerald.', icon: '🏺' },
    { id: 'mem_2', date: '2026-05-30', title: 'Sunset picnic', note: 'Golden hour hit different.', icon: '🧺' },
  ],
  settings: { accent: 'raspberry', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

const route = (screen, args = {}) => `
  history.pushState({ __betterBfRoute: { screen: '${screen}', args: ${JSON.stringify(args)}, depth: 1 } }, '', location.href);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
`;

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

await page.goto(URL);
await page.waitForTimeout(800);
await page.evaluate((seed) => localStorage.setItem('bbf:state:v2', JSON.stringify(seed)), SEED);
await page.goto(URL);
await page.waitForTimeout(1500);

// pick a scheduled big with a spot if possible, mark some completions for points
const ids = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  const now = Date.now();
  (s.schedule?.small || []).slice(0, 3).forEach(i => { s.completions[i.id] = { done: true, at: now }; });
  localStorage.setItem('bbf:state:v2', JSON.stringify(s));
  return { big: s.schedule?.big?.id, bigIdea: s.schedule?.big?.ideaId, bw: s.schedule?.biweekly?.[0]?.id };
});
await page.goto(URL);
await page.waitForTimeout(1200);

await page.evaluate(route('detail', { sid: ids.big, kind: 'big' }));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/detail-big-top.png` });
await page.evaluate(() => document.querySelector('.scr').scrollTo(0, 9999));
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/detail-big-bottom.png` });

// complete it → undo state
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find(b => b.textContent.includes('We did it'))?.click();
});
await page.waitForTimeout(800);
await page.evaluate(() => document.querySelector('.scr').scrollTo(0, 9999));
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/detail-big-done.png` });
await page.evaluate(() => {
  [...document.querySelectorAll('button')].find(b => b.textContent.includes('Undo'))?.click();
});
await page.waitForTimeout(600);

await page.evaluate(route('memories', {}));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/memories.png` });

// custom idea with an AI-style spot (simulates v1 import) + a planned date with a place
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('bbf:state:v2'));
  s.customIdeas.big.push({
    id: 'cb_spot1', title: 'Natural wine + vinyl night', icon: '🍷',
    blurb: 'A candle-lit natural wine bar that spins records, then a slow walk home.',
    duration: '3h', cost: '$90', tags: ['live jazz', 'cozy', 'golden hour'],
    checklist: ['Book a window table', 'Pick the walking route home'],
    spot: { name: 'Kieliszki na Próżnej', neighborhood: 'Śródmieście', why: 'Cozy, candle-lit, and the wine list matches her taste.', url: 'https://example.com' },
  });
  if (s.schedule?.big) { s.schedule.big.ideaId = 'cb_spot1'; }
  s.plannedDates.push({
    id: 'pd_1', title: 'Saturday flower market run', icon: '💐',
    date: '2026-06-13', time: '10:00', place: 'Hala Mirowska',
    notes: 'Coffee first, then let her pick the bouquet.',
    checklist: [{ label: 'Bring cash', done: false }],
  });
  localStorage.setItem('bbf:state:v2', JSON.stringify(s));
});
await page.goto(URL);
await page.waitForTimeout(1200);
await page.evaluate(route('detail', { sid: ids.big, kind: 'big' }));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/detail-with-spot.png` });
await page.evaluate(route('detail', { pid: 'pd_1', kind: 'planned' }));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/detail-planned-place.png` });

console.log(JSON.stringify(ids));
await browser.close();
