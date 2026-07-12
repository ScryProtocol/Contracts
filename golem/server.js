import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore } from './lib/store.js';
import { createApi } from './lib/api.js';
import { createRunner } from './runner/runner.js';
import { createMockProvider } from './runner/mock.js';
import { createAnthropicProvider } from './runner/anthropic.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function pickProvider() {
  const mode = process.env.GOLEM_PROVIDER ?? 'auto';
  const key = process.env.ANTHROPIC_API_KEY;
  if (mode === 'anthropic' || (mode === 'auto' && key)) {
    return createAnthropicProvider({ apiKey: key, model: process.env.GOLEM_MODEL || 'claude-sonnet-5' });
  }
  return createMockProvider();
}

export async function createServer({ port = 0, dataDir, provider = null, artifactsRoot = null } = {}) {
  const dir = dataDir === undefined ? path.join(HERE, 'data') : dataDir; // null → in-memory
  const store = createStore(dir);
  const artifacts = artifactsRoot
    ?? (dir ? path.join(dir, 'artifacts') : fs.mkdtempSync(path.join(os.tmpdir(), 'golem-artifacts-')));

  let api;
  const runner = createRunner({
    store,
    provider: provider ?? pickProvider(),
    artifactsRoot: artifacts,
    concurrency: Number(process.env.GOLEM_CONCURRENCY || 2),
    emit: e => api?.broadcastEphemeral(e),
  });
  api = createApi({ store, runner, artifactsRoot: artifacts, publicDir: path.join(HERE, 'public') });

  const server = http.createServer((req, res) => {
    api.handle(req, res).catch(err => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'the kiln misfired' }));
      } else {
        res.end();
      }
      console.error('golem error:', err);
    });
  });
  await new Promise(resolve => server.listen(port, resolve));

  return {
    server,
    store,
    runner,
    port: server.address().port,
    close() {
      api.shutdown();
      server.closeAllConnections?.();
      return new Promise(resolve => server.close(resolve));
    },
  };
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.GOLEM_PORT || 4808);
  const dataDir = process.env.GOLEM_DATA || path.join(HERE, 'data');
  createServer({ port, dataDir }).then(app => {
    const provider = process.env.GOLEM_PROVIDER
      ?? (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'mock');
    console.log(`golem awake on http://localhost:${app.port} (provider: ${provider}, data: ${dataDir})`);
  });
}
