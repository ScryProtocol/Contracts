import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { generateOpenAIText, openAIErrorPayload, streamOpenAIText } from './server/openai-ai-sdk.js';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        const error = new Error('Request body too large.');
        error.status = 413;
        reject(error);
        req.destroy();
      }
    });
    req.on('error', reject);
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const error = new Error('Invalid JSON request body.');
        error.status = 400;
        reject(error);
      }
    });
  });
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function startJsonLineStream(res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

function writeJsonLine(res, event) {
  if (res.destroyed || res.writableEnded) return;
  res.write(`${JSON.stringify(event)}\n`);
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const anthropicKey = env.ANTHROPIC_API_KEY || '';
  const openaiKey = env.OPENAI_API_KEY || '';
  const openaiBase = env.OPENAI_BASE_URL || 'https://api.openai.com';
  const openaiTimeoutMs = env.OPENAI_GENERATE_TIMEOUT_MS || env.VITE_OPENAI_GENERATE_TIMEOUT_MS;

  return {
    plugins: [
      {
        name: 'better-bf-openai-ai-sdk',
        configureServer(server) {
          server.middlewares.use('/api/openai/generate-text', async (req, res) => {
            if (req.method === 'OPTIONS') {
              res.statusCode = 204;
              res.end();
              return;
            }
            if (req.method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed.' });
              return;
            }
            try {
              const body = await readJsonBody(req);
              if (body?.stream) {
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
                    body,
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
                  const { status, body: errorBody } = openAIErrorPayload(error);
                  if (!streaming && !res.headersSent) {
                    sendJson(res, status, errorBody);
                  } else if (!res.destroyed && !res.writableEnded) {
                    onEvent({ type: 'error', status, error: errorBody.error });
                    res.end();
                  }
                }
                return;
              }

              const controller = new AbortController();
              let finished = false;
              res.on('close', () => {
                if (!finished && !res.writableEnded) {
                  controller.abort(new Error('client disconnected'));
                }
              });
              const result = await generateOpenAIText({
                body,
                apiKey: openaiKey,
                baseURL: openaiBase,
                timeoutMs: openaiTimeoutMs,
                abortSignal: controller.signal,
              });
              finished = true;
              sendJson(res, 200, result);
            } catch (error) {
              const { status, body } = openAIErrorPayload(error);
              sendJson(res, status, body);
            }
          });
        },
      },
      react(),
    ],
    server: {
      port: 5173,
      open: true,
      proxy: {
        '/api/anthropic': {
          target: 'https://api.anthropic.com',
          changeOrigin: true,
          secure: true,
          rewrite: (p) => p.replace(/^\/api\/anthropic/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              if (anthropicKey) proxyReq.setHeader('x-api-key', anthropicKey);
              proxyReq.setHeader('anthropic-version', '2023-06-01');
              proxyReq.setHeader('anthropic-dangerous-direct-browser-access', 'true');
            });
          },
        },
        '/api/openai': {
          target: 'https://api.openai.com',
          changeOrigin: true,
          secure: true,
          rewrite: (p) => p.replace(/^\/api\/openai/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              if (openaiKey) proxyReq.setHeader('Authorization', `Bearer ${openaiKey}`);
            });
          },
        },
      },
    },
  };
});
