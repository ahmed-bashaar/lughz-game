// Serves the built game (dist/) and the signalling socket at /signal on one port: what Railway and `npm run host` run.
// Usage: npm run build && PORT=8080 node server/web.mjs
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { onConnection, wsOptions } from './rooms.mjs';

const PORT = Number(process.env.PORT || 8080);
const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};

async function file(path) {
  const s = await stat(path).catch(() => null);
  return s?.isFile() ? s : null;
}

// TURN relays phones that can't reach each other directly (different networks, strict routers).
// ExpressTURN's free plan gives one fixed login, set on the host as TURN_URLS (comma-separated), TURN_USERNAME and TURN_CREDENTIAL.
// shortcut: the login is handed to any visitor; move to a provider with short-lived logins if strangers start using up the quota.
const { TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL } = process.env;
const ICE = JSON.stringify(TURN_URLS ? [{ urls: TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean).map((u) => (/^(turns?|stun):/.test(u) ? u : `turn:${u}`)), username: TURN_USERNAME, credential: TURN_CREDENTIAL }] : []);

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  if (req.url === '/ice') return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(ICE);
  let rel;
  try {
    rel = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  } catch {
    return res.writeHead(400).end();
  }
  let path = join(DIST, rel);
  if (path !== DIST && !path.startsWith(DIST + sep)) return res.writeHead(403).end(); // no climbing out of dist
  let s = await file(path);
  if (!s && !extname(rel)) s = await file((path = join(DIST, 'index.html'))); // app routes fall back to the page
  if (!s) return res.writeHead(404).end();
  const name = path.slice(DIST.length + 1);
  // Hashed build files never change; the page, service worker and manifest must be fresh so updates arrive.
  const cache = name.startsWith(`assets${sep}`) ? 'public, max-age=31536000, immutable' : /\.(html|js|webmanifest)$/.test(name) && !name.includes(sep) ? 'no-cache' : 'public, max-age=86400';
  res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Content-Length': s.size, 'Cache-Control': cache });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
});

const wss = new WebSocketServer({ noServer: true, ...wsOptions });
wss.on('connection', onConnection);
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/signal') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

// Proxies (Railway's included) close idle sockets: a ping every 25 s keeps lobbies open.
setInterval(() => wss.clients.forEach((ws) => ws.ping()), 25_000).unref();

server.listen(PORT, () => console.log(`Lughz on :${PORT}`));
export { server };
