import pw from '/workspaces/Contracts/better-bf/node_modules/playwright-core/index.js';
const { chromium } = pw;
const url = 'file://' + process.cwd() + '/site/index.html';
const browser = await chromium.launch();

// Desktop — hero (above fold) + full page
const d = await browser.newPage({ viewport: { width: 1280, height: 860 } });
await d.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(()=>{});
await d.waitForTimeout(1200);
await d.screenshot({ path: 'site/_shot_hero.png', clip: { x:0, y:0, width:1280, height:860 } });
await d.screenshot({ path: 'site/_shot_full.png', fullPage: true });

// Mobile full
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await m.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(()=>{});
await m.waitForTimeout(1000);
await m.screenshot({ path: 'site/_shot_mobile.png', fullPage: true });

// Dark mode hero
const dk = await browser.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
await dk.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(()=>{});
await dk.waitForTimeout(1000);
await dk.screenshot({ path: 'site/_shot_dark.png', clip: { x:0, y:0, width:1280, height:860 } });

const h = await d.evaluate(() => document.body.scrollHeight);
const title = await d.title();
console.log('shots done · title:', JSON.stringify(title), '· full height:', h, 'px');
await browser.close();
