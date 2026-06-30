const path = require('node:path');
const { chromium } = require(process.env.PW);

const IN = process.argv[2] || 'hire-payments.html';
const OUT = process.argv[3] || 'hire-payments.pdf';
const url = 'file://' + path.resolve(IN);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(500);
  await p.pdf({
    path: OUT,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: '0', bottom: '0', left: '0', right: '0' },
  });
  console.log('wrote', OUT);
  await b.close();
})().catch(e => { console.error('RENDER FAIL:', e.message); process.exit(1); });
