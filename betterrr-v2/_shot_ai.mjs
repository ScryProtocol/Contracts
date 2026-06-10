// Throwaway screenshot harness for the PlanAI screen. Intercepts the AI
// proxy with a canned plan so every state renders without a live model call.
import { chromium } from 'playwright-core';

const CHROME = process.env.CHROME || '/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome';
const URL = process.env.URL || 'http://localhost:5180';
const OUT = '/tmp/v2shots';

const SEED = {
  onboarded: true,
  profile: {
    partnerName: 'Mia', userName: 'Dev', partnerKind: 'girlfriend',
    birthday: '1999-07-02', anniversary: '2023-09-16', city: 'Warsaw',
    bio: 'Loves slow mornings, hates surprises that involve crowds. Obsessed with Ghibli and her sourdough starter named Bread Pitt.',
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
  completions: {}, specialPlans: {}, plannedDates: [], memories: [],
  settings: { accent: 'raspberry', budget: 'relaxed', smallCadence: 'light', dateFreq: 'big_bw2' },
};

const spot = (name, hood, why) => ({ name, neighborhood: hood, url: 'https://example.com', why });
const idea = (title, icon, blurb, dur, cost, tags, checklist, spots = []) =>
  ({ title, icon, blurb, duration: dur, cost, tags, checklist, spots });

const PLAN = {
  big: [
    idea('Ghibli night picnic at the botanic garden', '🌿', 'Golden-hour picnic with a projector screening of Totoro, plus a bouquet from the flower market.', '4h', '$80', ['ghibli', 'picnic', 'golden hour'],
      ['Reserve the garden lawn slot', 'Charge the mini projector', 'Pick up peonies that morning', 'Pack the good cheese + blanket'],
      [spot('Ogród Saski', 'Śródmieście', 'Quiet lawns and golden-hour light she loves'), spot('Łazienki Park', 'Ujazdów', 'Peacocks + ponds, very Ghibli'), spot('Pole Mokotowskie', 'Mokotów', 'Roomy and low-key for a projector setup')]),
    idea('Hand-thrown ramen bowls, then ramen', '🍜', 'A pottery session to throw the bowls, then a steaming shoyu ramen to break them in next week.', '3.5h', '$120', ['pottery', 'ramen'],
      ['Book the wheel-throwing class for two', 'Reserve ramen seats for the glaze pickup date', 'Bring an apron she can ruin'],
      [spot('Studio Gliny', 'Praga', 'Beginner-friendly wheel classes'), spot('Warsaw Ceramics Lab', 'Powiśle', 'Small groups, date-night vibe'), spot('Mokotów Makers', 'Mokotów', 'Weekend slots, kiln included')]),
    idea('Sourdough masterclass with Bread Pitt', '🍞', 'A pro baking workshop where her starter gets a glow-up — and you finally learn to shape a boule.', '3h', '$90', ['baking', 'sourdough'],
      ['Book the workshop (bring-your-own-starter)', 'Buy a banneton as a souvenir', 'Plan a picnic for the warm loaf']),
  ],
  biweekly: [
    idea('Jazz cellar + late-night pierogi', '🎷', 'A tiny live-jazz basement set, then dumplings at midnight.', '2.5h', '$60', ['live jazz', 'food'],
      ['Check the trio lineup', 'Book the corner table'],
      [spot('Jassmine', 'Śródmieście', 'Intimate sets, great acoustics'), spot('12on14 Jazz Club', 'Centrum', 'World-class bookings'), spot('BARdzo Bardzo', 'Nowy Świat', 'Casual, late kitchen')]),
    idea('Bookstore roulette', '📚', 'Each of you picks a book for the other under 40 zł, then café verdicts.', '2h', '$25', ['bookstores', 'cozy'],
      ['Pick the bookstore with a café', 'Set the 40 zł cap']),
    idea('A24 double feature den', '🎬', 'Blanket fort, two A24 films, intermission snack tasting.', '3h', '$20', ['a24', 'nights in'],
      ['Pick the double bill', 'Build the fort before she gets home']),
    idea('Flower market dawn raid', '🌷', 'Early flower market run, she picks armfuls, breakfast after.', '2h', '$35', ['flower markets'],
      ['Set the alarm — stalls peak at 7am', 'Scout the breakfast spot nearby']),
    idea('Hike + thermos surprise', '🥾', 'Short forest loop with her favorite soup in a thermos at the viewpoint.', '3h', 'Free', ['hiking', 'picnics'],
      ['Cook + thermos the soup', 'Check the weather window']),
  ],
  small: [
    idea('Sticky note on the mirror', '📝', 'One specific thing she did this week that you loved.', '2 min', 'Free', ['notes']),
    idea('Feed Bread Pitt', '🍞', 'Do the starter feeding before she remembers.', '5 min', 'Free', ['acts of service']),
    idea('Ghibli soundtrack morning', '🎧', 'Joe Hisaishi over slow-morning coffee.', '10 min', 'Free', ['music', 'mornings']),
    idea('One stem, no occasion', '🌷', 'A single peony on her desk.', '10 min', '$3', ['flowers']),
    idea('Queue her comfort film', '🎬', 'Kiki ready to play when she flops on the couch.', '3 min', 'Free', ['movies']),
    idea('Tea before she asks', '🍵', 'Her exact order, timed to her wind-down.', '5 min', 'Free', ['quality time']),
    idea('Pocket-note in her coat', '🧥', 'A tiny note she finds on her commute.', '2 min', 'Free', ['notes']),
    idea('Bookmark upgrade', '🔖', 'A pressed flower bookmark in her current read.', '10 min', 'Free', ['bookstores']),
  ],
  specials: {
    bday_2026: [
      idea('Birthday: secret supper club', '🎂', 'A chef\'s-table dinner with her three favorite people smuggled in for dessert.', '4h', '$200', ['birthday', 'food'],
        ['Book the chef\'s table', 'Coordinate the dessert ambush', 'Order the cake topper', 'Write the birthday letter', 'Arrange flowers for the table'],
        [spot('Opasły Tom', 'Powiśle', 'Seasonal tasting menu she\'d love'), spot('Rozbrat 20', 'Powiśle', 'Intimate chef\'s counter'), spot('Bibenda', 'Śródmieście', 'Lively but cozy for a group finish')]),
      idea('Birthday: Ghibli day, full immersion', '🌀', 'Totoro breakfast, forest walk, museum-grade merch hunt, Howl\'s at night.', '8h', '$120', ['ghibli', 'birthday'],
        ['Plan the breakfast menu', 'Map the forest loop', 'Pre-buy the evening screening', 'Hide the merch gift', 'Make the day-pass "ticket"']),
      idea('Birthday: pottery wheel party', '🏺', 'Private wheel session with friends, everyone throws her a birthday bowl.', '3h', '$150', ['pottery', 'birthday'],
        ['Book the private studio', 'Invite the group chat', 'Order mini cakes', 'Plan the bowl reveal next month', 'Bring candles for the studio']),
    ],
  },
};

const route = (screen, args = {}) => `
  history.pushState({ __betterBfRoute: { screen: '${screen}', args: ${JSON.stringify(args)}, depth: 1 } }, '', location.href);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
`;

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

// Canned proxy: delay so the loading state is photographable, then JSON.
await page.route('**/generate-text', async r => {
  await new Promise(res => setTimeout(res, 2500));
  await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(PLAN) }) });
});

await page.goto(URL);
await page.evaluate((seed) => localStorage.setItem('bbf:state:v2', JSON.stringify(seed)), SEED);
await page.goto(URL);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/10-home-ai-button.png` });

await page.evaluate(route('planai'));
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/11-planai-loading.png` });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/12-planai-picking.png` });

// pick the first big option → checklist + spots expand
await page.locator('.card.tap', { hasText: 'Ghibli night picnic' }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/13-planai-picked.png` });

// pick everything, scroll to the confirm bar. The two biweekly slots list the
// same 5 options, so target the second slot's instance with nth(1).
await page.locator('.card.tap', { hasText: 'Jazz cellar' }).first().click();
await page.waitForTimeout(250);
await page.locator('.card.tap', { hasText: 'Bookstore roulette' }).nth(1).click();
await page.waitForTimeout(250);
await page.locator('.card.tap', { hasText: 'secret supper club' }).first().click();
await page.waitForTimeout(250);
await page.evaluate(() => document.querySelector('.scr').scrollTo(0, 999999));
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/14-planai-allpicked.png` });

// confirm → home with the AI schedule live
await page.locator('button', { hasText: 'Lock in this month' }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/15-home-after-ai.png` });

// special screen should resolve the AI pick
await page.evaluate(route('special', { eventId: 'bday_2026', kind: 'birthday' }));
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/16-special-ai-pick.png` });

await browser.close();
console.log('done');
