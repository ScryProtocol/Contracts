import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateOpenAIText, openAIErrorPayload, streamOpenAIText } from './server/openai-ai-sdk.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = Number(process.env.PORT || 4173);
const anthropicKey = process.env.ANTHROPIC_API_KEY;
const anthropicBase = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const openaiKey = process.env.OPENAI_API_KEY;
const openaiBase = process.env.OPENAI_BASE_URL || 'https://api.openai.com';
const openaiTimeoutMs = process.env.OPENAI_GENERATE_TIMEOUT_MS;
const defaultAllowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost',
];
const allowedOrigins = (process.env.CORS_ORIGIN || defaultAllowedOrigins.join(','))
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigins.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

app.use(express.json({ limit: '2mb' }));

const HOP_BY_HOP = new Set([
  'content-length',
  'connection',
  'transfer-encoding',
  'keep-alive',
  // Node fetch decodes compressed upstream bodies before we pipe them. Keeping
  // these headers makes native HTTP clients try to decompress JSON bytes again.
  'content-encoding',
  'content-range',
]);

function startJsonLineStream(res) {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

function writeJsonLine(res, event) {
  if (res.destroyed || res.writableEnded) return;
  res.write(`${JSON.stringify(event)}\n`);
}

async function pipeUpstream(upstreamRes, res) {
  res.status(upstreamRes.status);
  upstreamRes.headers.forEach((value, key) => {
    if (HOP_BY_HOP.has(key.toLowerCase())) return;
    res.setHeader(key, value);
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  if (!upstreamRes.body) return res.end();
  const reader = upstreamRes.body.getReader();
  res.on('close', () => { try { reader.cancel(); } catch {} });
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!res.write(Buffer.from(value))) {
      await new Promise(r => res.once('drain', r));
    }
  }
  res.end();
}

app.use('/api/anthropic', async (req, res) => {
  if (!anthropicKey) {
    return res.status(401).json({
      error: 'Missing Anthropic API key on the server. Set ANTHROPIC_API_KEY to enable AI planning.',
    });
  }

  const upstreamUrl = `${anthropicBase}${req.path}`;
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': anthropicKey,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  try {
    const response = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : JSON.stringify(req.body),
    });
    await pipeUpstream(response, res);
  } catch (error) {
    if (!res.headersSent) {
      res.status(502).json({
        error: `Failed to proxy Anthropic request: ${error?.message || 'network error'}`,
      });
    } else {
      res.end();
    }
  }
});

app.post('/api/openai/generate-text', async (req, res) => {
  if (req.body?.stream) {
    const controller = new AbortController();
    let streaming = false;
    let finished = false;
    res.on('close', () => {
      if (!finished && !res.writableEnded) {
        controller.abort(new Error('client disconnected'));
      }
    });

    const onEvent = (event) => {
      if (res.destroyed || res.writableEnded) return;
      if (!streaming) {
        streaming = true;
        startJsonLineStream(res);
      }
      writeJsonLine(res, event);
    };

    try {
      await streamOpenAIText({
        body: req.body,
        apiKey: openaiKey,
        baseURL: openaiBase,
        timeoutMs: openaiTimeoutMs,
        abortSignal: controller.signal,
        onEvent,
      });
      finished = true;
      if (!res.writableEnded) res.end();
    } catch (error) {
      finished = true;
      const { status, body } = openAIErrorPayload(error);
      if (!streaming && !res.headersSent) {
        res.status(status).json(body);
      } else if (!res.destroyed && !res.writableEnded) {
        onEvent({ type: 'error', status, error: body.error });
        res.end();
      }
    }
    return;
  }

  const controller = new AbortController();
  let finished = false;
  res.on('close', () => {
    if (!finished && !res.writableEnded) controller.abort(new Error('client disconnected'));
  });

  try {
    const result = await generateOpenAIText({
      body: req.body,
      apiKey: openaiKey,
      baseURL: openaiBase,
      timeoutMs: openaiTimeoutMs,
      abortSignal: controller.signal,
    });
    finished = true;
    res.json(result);
  } catch (error) {
    finished = true;
    const { status, body } = openAIErrorPayload(error);
    res.status(status).json(body);
  }
});

app.all('/api/openai/generate-text', (_req, res) => {
  res.status(405).json({ error: 'Method not allowed.' });
});

app.use('/api/openai', async (req, res) => {
  if (!openaiKey) {
    return res.status(401).json({
      error: 'Missing OpenAI API key on the server. Set OPENAI_API_KEY to enable AI planning.',
    });
  }

  const upstreamUrl = `${openaiBase}${req.path}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${openaiKey}`,
  };

  try {
    const response = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : JSON.stringify(req.body),
    });
    await pipeUpstream(response, res);
  } catch (error) {
    if (!res.headersSent) {
      res.status(502).json({
        error: `Failed to proxy OpenAI request: ${error?.message || 'network error'}`,
      });
    } else {
      res.end();
    }
  }
});

app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

const server = app.listen(port, () => {
  console.log(`better-bf server listening on http://localhost:${port}`);
});
server.requestTimeout = 0;
server.headersTimeout = 0;
server.keepAliveTimeout = 120000;
