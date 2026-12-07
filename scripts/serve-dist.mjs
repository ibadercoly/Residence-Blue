import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const BROWSER_DIR = path.resolve('apps/web/dist/residence-blue-web/browser');
const PORT = Number(process.env.PORT || 4200);
const API_PORT = Number(process.env.API_PORT || 3000);

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
};

const fileCache = new Map();
const gzipCache = new Map();
const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.css', '.json', '.txt']);

// Durcissement : un serveur de test ne doit JAMAIS s'arrêter à cause d'une
// erreur isolée. On journalise et on continue de servir.
process.on('uncaughtException', (err) => {
  console.error('[serve-dist] uncaughtException (processus conservé)', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[serve-dist] unhandledRejection (processus conservé)', err);
});

const server = http.createServer((req, res) => {
  // Proxy vers l'API backend si la requête commence par /api ou /health
  if (req.url.startsWith('/api') || req.url.startsWith('/health')) {
    const proxyReq = http.request({
      hostname: '127.0.0.1',
      port: API_PORT,
      path: req.url,
      method: req.method,
      agent: false,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${API_PORT}`,
        connection: 'close',
      },
    }, (proxyRes) => {
      // Sécurité : une erreur amont ne doit pas tuer le serveur NI laisser la
      // réponse ouverte indéfiniment. On termine proprement la réponse client.
      proxyRes.on('error', (err) => {
        console.error('[serve-dist] erreur flux amont', err.message);
        if (req.aborted || res.writableEnded) return;
        try { res.end(); } catch { /* connexion fermée */ }
      });
      try {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
      } catch {
        proxyRes.resume();
        return;
      }
      proxyRes.pipe(res);
    });

    req.on('aborted', () => proxyReq.destroy());
    res.on('close', () => { if (!res.writableEnded) proxyReq.destroy(); });
    proxyReq.on('error', (err) => {
      if (req.aborted || res.writableEnded) return;
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `API indisponible sur 127.0.0.1:${API_PORT}`, details: err.message }));
    });

    req.pipe(proxyReq);
    return;
  }

  const urlPath = req.url.split('?')[0];
  let filePath = path.join(BROWSER_DIR, urlPath === '/' ? 'index.html' : urlPath);

  const staticExt = path.extname(urlPath).toLowerCase();
  const isStaticAsset = Boolean(staticExt && staticExt !== '.html');

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (isStaticAsset) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    filePath = path.join(BROWSER_DIR, 'index.html');
  }

  const baseName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || 'application/octet-stream';
  const isEntryOrSw =
    ext === '.html' ||
    baseName === 'ngsw.json' ||
    baseName === 'ngsw-worker.js' ||
    baseName === 'safety-worker.js' ||
    baseName === 'manifest.webmanifest';

  try {
    let data = isEntryOrSw ? null : fileCache.get(filePath);
    if (!data) {
      data = fs.readFileSync(filePath);
      if (!isEntryOrSw) {
        fileCache.set(filePath, data);
      }
    }

    const totalSize = data.length;
    const cacheControl = isEntryOrSw
      ? 'no-store, no-cache, must-revalidate'
      : 'public, max-age=31536000, immutable';
    const baseHeaders = {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': cacheControl,
      'Accept-Ranges': 'bytes',
    };

    const rangeHeader = req.headers.range;
    if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.slice(6).split('-');
      const start = startStr ? Number.parseInt(startStr, 10) : 0;
      const end = endStr ? Math.min(Number.parseInt(endStr, 10), totalSize - 1) : totalSize - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || start >= totalSize) {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${totalSize}`,
        });
        res.end();
        return;
      }

      const chunk = data.subarray(start, end + 1);
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': String(chunk.length),
      });
      res.end(chunk);
      return;
    }

    res.writeHead(200, {
      ...baseHeaders,
      ...(COMPRESSIBLE_EXTS.has(ext) &&
      String(req.headers['accept-encoding'] || '').includes('gzip')
        ? (() => {
            let gz = isEntryOrSw ? null : gzipCache.get(filePath);
            if (!gz) {
              gz = zlib.gzipSync(data, { level: 6 });
              if (!isEntryOrSw) gzipCache.set(filePath, gz);
            }
            data = gz;
            return {
              'Content-Encoding': 'gzip',
              Vary: 'Accept-Encoding',
              'Content-Length': String(gz.length),
            };
          })()
        : { 'Content-Length': String(totalSize) }),
    });
    res.end(data);
  } catch (e) {
    res.writeHead(404);
    res.end();
  }
});

server.on('error', (err) => console.error('[serve-dist] erreur serveur', err));

server.listen(PORT, () => {
  console.log(`Serveur statique de production démarré sur http://localhost:${PORT}`);
});
