import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function loadCreateApiApp(): Promise<() => express.Express> {
  const bundledApiPath = path.resolve(__dirname, 'dist', 'apiApp.mjs');
  const isDev = process.env['NODE_ENV'] === 'development';
  if (!isDev && fs.existsSync(bundledApiPath)) {
    const mod = (await import(pathToFileURL(bundledApiPath).href)) as {
      createApiApp: () => express.Express;
    };
    return mod.createApiApp;
  }
  const mod = await import('./src/apiApp.ts');
  return mod.createApiApp;
}

async function startServer() {
  const createApiApp = await loadCreateApiApp();
  const app = createApiApp();
  const httpServer = http.createServer(app);

  const distPath = path.resolve(__dirname, 'dist');
  const indexHtmlPath = path.join(distPath, 'index.html');
  const isProd = process.env['NODE_ENV'] !== 'development' && fs.existsSync(indexHtmlPath);

  if (isProd) {
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '1h',
      }),
    );
    const rawIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');

      const hostRaw = req.headers['x-forwarded-host'] ?? req.headers.host;
      const host = (Array.isArray(hostRaw) ? hostRaw[0] : hostRaw)?.split(',')[0]?.trim() ?? '';
      if (host.endsWith('.run.app')) {
        const previewImageUrl = `https://${host}/og-drhakeemai.jpg`;
        const previewLogoUrl = `https://${host}/logo.png`;
        res.send(
          rawIndexHtml
            .replaceAll('https://drhakeemai.com/og-drhakeemai.jpg', previewImageUrl)
            .replaceAll('https://drhakeemai.com/logo.png', previewLogoUrl),
        );
        return;
      }

      res.send(rawIndexHtml);
    });
  } else {
    const hmrDisabled = process.env['DISABLE_HMR'] === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-disabled',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    'const createWebSocketModuleRunnerTransport = (options) => {',
                    'const createWebSocketModuleRunnerTransport = (options) => { return { async connect() {}, disconnect() {}, send() {} };',
                  );
                }
                return undefined;
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : undefined,
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env['PORT'] ?? 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`HAKEEM AI full-stack server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HAKEEM AI server:', err);
  process.exit(1);
});
