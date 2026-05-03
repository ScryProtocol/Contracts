import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { generateOpenAIText, openAIErrorPayload } from './server/openai-ai-sdk.js';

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
              const result = await generateOpenAIText({
                body,
                apiKey: openaiKey,
                baseURL: openaiBase,
                timeoutMs: openaiTimeoutMs,
              });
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
