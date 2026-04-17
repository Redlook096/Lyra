import path from 'path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        // Browser CORS to Clearbit can fail; proxy in dev for company domain lookup.
        proxy: {
          '/api/clearbit-suggest': {
            target: 'https://autocomplete.clearbit.com',
            changeOrigin: true,
            rewrite: (p) => p.replace(/^\/api\/clearbit-suggest/, '/v1/companies/suggest'),
          },
        },
      },
      plugins: [
        react(),
        {
          name: 'llm-proxy',
          configureServer(server) {
            const env = loadEnv(mode, process.cwd(), '');
            const openAiEnvKey = env.OPENAI_API_KEY || process.env.OPENAI_API_KEY || '';

            server.middlewares.use('/api/llm/status', (req, res, next) => {
              if (req.method !== 'GET') {
                next();
                return;
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ openai: Boolean(openAiEnvKey), groq: false }));
            });

            server.middlewares.use(
              '/api/llm/chat/completions',
              (
                req: import('node:http').IncomingMessage,
                res: import('node:http').ServerResponse,
                next: (err?: unknown) => void,
              ) => {
              res.setHeader('Access-Control-Allow-Origin', '*');
              res.setHeader('Access-Control-Allow-Headers', 'content-type');
              res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
              if (req.method === 'OPTIONS') {
                res.statusCode = 204;
                res.end();
                return;
              }
              if (req.method !== 'POST') {
                next();
                return;
              }

              let body = '';
              let tooLarge = false;
              req.on('data', (chunk: Buffer) => {
                if (tooLarge) return;
                body += chunk.toString('utf8');
                if (body.length > 2_000_000) {
                  tooLarge = true;
                  res.statusCode = 413;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: { message: 'Request too large.' } }));
                }
              });

              req.on('end', async () => {
                if (tooLarge) return;
                try {
                  const parsed = JSON.parse(body || '{}') as {
                    model?: string;
                    messages?: Array<{ role: string; content: unknown }>;
                    temperature?: number;
                    stream?: boolean;
                    max_completion_tokens?: number;
                  };

                  const apiKey = openAiEnvKey;
                  if (!apiKey) {
                    res.statusCode = 500;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(
                      JSON.stringify({
                        error: {
                          message: 'Missing OPENAI_API_KEY on server.',
                        },
                      }),
                    );
                    return;
                  }

                  const baseUrl = 'https://api.openai.com/v1/chat/completions';

                  const defaultModel = 'gpt-4o-mini';
                  const upstream = await fetch(baseUrl, {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${apiKey}`,
                      'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                      model: parsed.model || defaultModel,
                      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
                      temperature: typeof parsed.temperature === 'number' ? parsed.temperature : 0.7,
                      stream: Boolean(parsed.stream),
                      max_completion_tokens:
                        typeof parsed.max_completion_tokens === 'number' ? parsed.max_completion_tokens : 4096,
                    }),
                  });

                  res.statusCode = upstream.status;
                  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
                  res.setHeader('Cache-Control', 'no-store');

                  if (!upstream.body) {
                    const text = await upstream.text();
                    res.end(text);
                    return;
                  }

                  const bodyStream = upstream.body as unknown as ReadableStream<Uint8Array>;
                  const stream = Readable.fromWeb(bodyStream);
                  stream.on('error', () => {
                    try {
                      res.end();
                    } catch {
                      /* ignore */
                    }
                  });
                  stream.pipe(res);
                } catch (e) {
                  res.statusCode = 500;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: { message: e instanceof Error ? e.message : 'Proxy error' } }));
                }
              });
              },
            );
          },
          configurePreviewServer(server) {
            const env = loadEnv(mode, process.cwd(), '');
            const openAiEnvKey = env.OPENAI_API_KEY || process.env.OPENAI_API_KEY || '';

            server.middlewares.use('/api/llm/status', (req, res, next) => {
              if (req.method !== 'GET') {
                next();
                return;
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ openai: Boolean(openAiEnvKey), groq: false }));
            });

            server.middlewares.use(
              '/api/llm/chat/completions',
              (
                req: import('node:http').IncomingMessage,
                res: import('node:http').ServerResponse,
                next: (err?: unknown) => void,
              ) => {
                res.setHeader('Access-Control-Allow-Origin', '*');
                res.setHeader('Access-Control-Allow-Headers', 'content-type');
                res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
                if (req.method === 'OPTIONS') {
                  res.statusCode = 204;
                  res.end();
                  return;
                }
                if (req.method !== 'POST') {
                  next();
                  return;
                }

                let body = '';
                let tooLarge = false;
                req.on('data', (chunk: Buffer) => {
                  if (tooLarge) return;
                  body += chunk.toString('utf8');
                  if (body.length > 2_000_000) {
                    tooLarge = true;
                    res.statusCode = 413;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ error: { message: 'Request too large.' } }));
                  }
                });

                req.on('end', async () => {
                  if (tooLarge) return;
                  try {
                    const parsed = JSON.parse(body || '{}') as {
                      model?: string;
                      messages?: Array<{ role: string; content: unknown }>;
                      temperature?: number;
                      stream?: boolean;
                      max_completion_tokens?: number;
                    };

                    const apiKey = openAiEnvKey;
                    if (!apiKey) {
                      res.statusCode = 500;
                      res.setHeader('Content-Type', 'application/json');
                      res.end(
                        JSON.stringify({
                          error: {
                            message: 'Missing OPENAI_API_KEY on server.',
                          },
                        }),
                      );
                      return;
                    }

                    const baseUrl = 'https://api.openai.com/v1/chat/completions';

                    const defaultModel = 'gpt-4o-mini';
                    const upstream = await fetch(baseUrl, {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                      },
                      body: JSON.stringify({
                        model: parsed.model || defaultModel,
                        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
                        temperature: typeof parsed.temperature === 'number' ? parsed.temperature : 0.7,
                        stream: Boolean(parsed.stream),
                        max_completion_tokens:
                          typeof parsed.max_completion_tokens === 'number' ? parsed.max_completion_tokens : 4096,
                      }),
                    });

                    res.statusCode = upstream.status;
                    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
                    res.setHeader('Cache-Control', 'no-store');

                    if (!upstream.body) {
                      const text = await upstream.text();
                      res.end(text);
                      return;
                    }

                    const bodyStream = upstream.body as unknown as ReadableStream<Uint8Array>;
                    const stream = Readable.fromWeb(bodyStream);
                    stream.on('error', () => {
                      try {
                        res.end();
                      } catch {
                        /* ignore */
                      }
                    });
                    stream.pipe(res);
                  } catch (e) {
                    res.statusCode = 500;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ error: { message: e instanceof Error ? e.message : 'Proxy error' } }));
                  }
                });
              },
            );
          },
        },
        {
          name: 'page-theme-api',
          configureServer(server) {
            server.middlewares.use('/api/page-theme', async (req, res, next) => {
              if (req.method !== 'GET') {
                next();
                return;
              }
              try {
                const host = req.headers.host ?? 'localhost';
                const u = new URL(req.url || '/', `http://${host}`);
                const raw = u.searchParams.get('url');
                if (!raw) {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'missing url' }));
                  return;
                }
                let target: URL;
                try {
                  target = new URL(raw);
                } catch {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'invalid url' }));
                  return;
                }
                if (target.protocol !== 'http:' && target.protocol !== 'https:') {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'only http(s)' }));
                  return;
                }
                const ctrl = new AbortController();
                const to = setTimeout(() => ctrl.abort(), 8000);
                const r = await fetch(target.toString(), {
                  signal: ctrl.signal,
                  headers: {
                    'User-Agent':
                      'Mozilla/5.0 (compatible; LyraThemeBot/1.0)',
                    Accept: 'text/html,application/xhtml+xml',
                  },
                });
                clearTimeout(to);
                const html = await r.text();
                const limited = html.slice(0, 600_000);
                const title = limited
                  .match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
                  ?.replace(/<[^>]+>/g, '')
                  ?.replace(/\s+/g, ' ')
                  ?.trim();
                const themeColor =
                  limited.match(/<meta[^>]*name=["']theme-color["'][^>]*content=["']([^"']+)["']/i)?.[1] ??
                  limited.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']theme-color["']/i)?.[1];
                const description =
                  limited.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i)?.[1] ??
                  limited.match(/property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
                const ogImage = limited.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
                const stripped = limited
                  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const headings: string[] = [];
                const hre = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
                let hm: RegExpExecArray | null;
                while ((hm = hre.exec(limited)) && headings.length < 14) {
                  const text = hm[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
                  if (text) headings.push(text);
                }
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(
                  JSON.stringify({
                    url: target.toString(),
                    title,
                    description,
                    themeColor,
                    ogImage,
                    headingHints: headings,
                    sampleText: stripped.slice(0, 4000),
                  }),
                );
              } catch (e) {
                res.statusCode = 502;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: e instanceof Error ? e.message : 'fetch failed' }));
              }
            });
          },
        },
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
