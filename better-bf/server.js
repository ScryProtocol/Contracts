import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = Number(process.env.PORT || 4173);
const anthropicKey = process.env.ANTHROPIC_API_KEY;
const anthropicBase = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const openaiKey = process.env.OPENAI_API_KEY;
const openaiBase = process.env.OPENAI_BASE_URL || 'https://api.openai.com';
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

app.use(express.json());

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

    const body = await response.text();
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'content-length' || key.toLowerCase() === 'connection') return;
      res.setHeader(key, value);
    });
    res.status(response.status).send(body);
  } catch (error) {
    res.status(502).json({
      error: `Failed to proxy Anthropic request: ${error?.message || 'network error'}`,
    });
  }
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

    const body = await response.text();
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'content-length' || key.toLowerCase() === 'connection') return;
      res.setHeader(key, value);
    });
    res.status(response.status).send(body);
  } catch (error) {
    res.status(502).json({
      error: `Failed to proxy OpenAI request: ${error?.message || 'network error'}`,
    });
  }
});

app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(port, () => {
  console.log(`better-bf server listening on http://localhost:${port}`);
});
