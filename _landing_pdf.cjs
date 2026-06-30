const path = require('node:path');
const { chromium } = require(process.env.PW);

const IN = process.argv[2] || 'docs/index.html';
const OUT = process.argv[3] || 'betterrr-landing.pdf';
const W = +(process.argv[4] || 1240);
const url = 'file://' + path.resolve(IN);

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: W, height: 1200 }, deviceScaleFactor: 2 });
  await p.goto(url, { waitUntil: 'networkidle' });
  // Print prep: reveal everything, kill transitions, and replace the vh-based
  // fixed blob "sky" with a full-height candy gradient so the whole poster has
  // atmosphere (vh blobs only cover one screen and break in a tall single page).
  await p.addStyleTag({ content: `
    *{animation:none!important}
    html{scroll-behavior:auto!important}
    /* these load-animate from opacity:0 via the 'pop' keyframe; with animations
       off for a deterministic render, force them visible explicitly */
    .reveal,[data-reveal],.eyebrow,h1.headline .w,.lede,.hero-actions,.trust,.stage{opacity:1!important;transform:none!important}
    .meter .b .fill,.langs .lang .wbar .fill{transition:none!important}
    .sky{display:none!important}
    body{
      background:
        radial-gradient(70% 38% at 12% 4%, #FFD9E6 0%, transparent 60%),
        radial-gradient(60% 30% at 92% 14%, #FFE9A6 0%, transparent 60%),
        radial-gradient(60% 26% at 6% 40%, #A7ECD6 0%, transparent 55%),
        radial-gradient(64% 30% at 96% 52%, #BFDDFF 0%, transparent 58%),
        radial-gradient(60% 26% at 16% 74%, #FFB3CF 0%, transparent 55%),
        radial-gradient(60% 28% at 90% 88%, #A7ECD6 0%, transparent 58%),
        #FFF4F4 !important;
    }
  ` });
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(() => {
    document.querySelectorAll('.reveal,[data-reveal],.meter,.langs').forEach(e => e.classList.add('in'));
    const c = document.querySelector('[data-count]'); if (c) c.innerHTML = '96<small>/100</small>';
  });
  await p.waitForTimeout(500);
  const H = await p.evaluate(() => Math.ceil(document.body.scrollHeight));
  await p.pdf({
    path: OUT,
    width: W + 'px',
    height: (H + 4) + 'px',
    printBackground: true,
    pageRanges: '1',
    margin: { top: '0', bottom: '0', left: '0', right: '0' },
  });
  console.log('wrote', OUT, 'one page', W, 'x', H);
  await b.close();
})().catch(e => { console.error('RENDER FAIL:', e.message); process.exit(1); });
