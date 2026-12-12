#!/usr/bin/env node
// A static file server for working on the site locally:  npm run dev  →  http://localhost:4173
// The site has no build step, so this only serves the docs folder the way GitHub Pages does.
//
//   node scripts/dev-server.mjs [--port 4173]
//
// Handy addresses:  /?demo=live  replays the last game as if it were live,  /?still  turns motion off.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('../docs', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const { values } = parseArgs({ options: { port: { type: 'string', default: process.env.PORT || '4173' } } });
const port = Number(values.port);

const server = createServer(async (request, response) => {
  const send = (status, text) => {
    response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(text);
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'Method not allowed');
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    return send(400, 'Bad request');
  }
  // Resolve inside the docs folder only.
  let file = path.join(ROOT, path.normalize(pathname));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(403, 'Forbidden');
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const info = await stat(file);
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-store' });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).pipe(response);
  } catch {
    send(404, 'Not found');
  }
});

server.listen(port, () => {
  console.log(`The North Board is on http://localhost:${port}`);
  console.log(`  live-game replay   http://localhost:${port}/?demo=live`);
  console.log(`  without motion     http://localhost:${port}/?still`);
});
