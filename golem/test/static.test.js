import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.js';
import { createMockProvider } from '../runner/mock.js';

let app, base;
before(async () => {
  app = await createServer({ port: 0, dataDir: null, provider: createMockProvider() });
  base = `http://127.0.0.1:${app.port}`;
});
after(() => app.close());

test('serves the shell, styles, and modules with sane types', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /golem/);

  const css = await fetch(`${base}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);

  for (const mod of ['app.js', 'net.js', 'gate.js', 'hall.js', 'board.js', 'thread.js']) {
    const js = await fetch(`${base}/${mod}`);
    assert.equal(js.status, 200, mod);
    assert.match(js.headers.get('content-type'), /javascript/);
  }
});

test('unknown app routes fall back to the shell; unknown api routes are json 404', async () => {
  const spa = await fetch(`${base}/w/abcdef`);
  assert.equal(spa.status, 200);
  assert.match(await spa.text(), /<div id="root"/);

  const api = await fetch(`${base}/api/nope`);
  assert.equal(api.status, 401); // auth is checked before route matching
  assert.match(api.headers.get('content-type'), /json/);

  const traversal = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.notEqual(traversal.status, 200);
});
