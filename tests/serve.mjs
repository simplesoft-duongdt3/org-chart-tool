// Minimal static server for local runs and e2e tests. Usage: node tests/serve.mjs [port]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.woff2': 'font/woff2' };

export function startServer(port = 0) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      if (p.startsWith('..') || p.includes('node_modules')) { res.writeHead(403).end(); return; }
      let file = join(ROOT, p || 'index.html');
      // optional: expose a local fixtures folder (e.g. a private .pptx) at /__fixtures/ for manual testing
      if (process.env.FIXTURE_DIR && p.startsWith('__fixtures/')) file = join(process.env.FIXTURE_DIR, p.slice(11));
      if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await startServer(Number(process.argv[2] || 5173));
  console.log(`Serving ${ROOT} at http://127.0.0.1:${s.address().port}/`);
}
