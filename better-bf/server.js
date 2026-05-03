import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateOpenAIText, openAIErrorPayload } from './server/openai-ai-sdk.js';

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

const HOP_BY_HOP = new Set(['content-length', 'connection', 'transfer-encoding', 'keep-alive']);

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
  try {
    const result = await generateOpenAIText({
      body: req.body,
      apiKey: openaiKey,
      baseURL: openaiBase,
      timeoutMs: openaiTimeoutMs,
    });
    res.json(result);
  } catch (error) {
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
