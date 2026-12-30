import http from 'node:http';
import os from 'node:os';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRealtimeServer } from './realtime.js';

/**
 * Production server: serves the built game from ./dist and the Socket.IO live mode
 * on the same origin. Run `npm run build` first, then `npm start`.
 */
const distRoot = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const port = Number(process.env.PORT ?? 8080);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

async function existingFile(candidate) {
  try {
    const info = await stat(candidate);
    if (info.isFile()) return candidate;
    if (info.isDirectory()) return existingFile(join(candidate, 'index.html'));
  } catch { /* missing */ }
  return null;
}

async function resolveStatic(urlPath) {
  let decoded = '/';
  try { decoded = decodeURIComponent((urlPath || '/').split('?')[0]); } catch { return null; }
  const relative = normalize(decoded).replace(/^([/\\])+/, '');
  const candidate = resolve(join(distRoot, relative));
  if (candidate !== distRoot && !candidate.startsWith(distRoot + sep)) return null;
  const file = await existingFile(candidate);
  if (file) return file;
  // Single-page fallback for extension-less routes.
  if (!extname(relative)) return existingFile(join(distRoot, 'index.html'));
  return null;
}

const server = http.createServer(async (request, response) => {
  try {
    const file = await resolveStatic(request.url);
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(existsSync(join(distRoot, 'index.html')) ? 'Not found' : 'Game not built yet — run npm run build, then npm start.');
      return;
    }
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    response.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    if (request.method === 'HEAD') { response.end(); return; }
    createReadStream(file).pipe(response);
  } catch (error) {
    console.error('[island] static error', error);
    if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Server error');
  }
});

createRealtimeServer(server);

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) found.push(entry.address);
    }
  }
  return found;
}

server.listen(port, '0.0.0.0', () => {
  console.log(`Our New Year Island is live at http://localhost:${port}`);
  for (const address of lanAddresses()) console.log(`  on the same Wi-Fi: http://${address}:${port}`);
  if (!existsSync(join(distRoot, 'index.html'))) console.warn('No dist/index.html yet — run `npm run build` first.');
  console.log('Open the same link on both phones; one taps ♥ → Room banao, the other joins with the code or the shared link.');
});
