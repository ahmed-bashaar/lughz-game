// Host a game on this computer for every device on the same Wi-Fi: serves the built game and runs the signalling server.
// Usage: npm run host (from the project folder)
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

const WEB_PORT = 4173;
try {
  await import('./signal.mjs');
} catch (e) {
  console.error(`The signalling server could not start (${e.code || e.message}).\nFirst time? Run: npm install --prefix server`);
  process.exit(1);
}

const root = fileURLToPath(new URL('..', import.meta.url));
const web = spawn('npx', ['vite', 'preview', '--host', '--port', String(WEB_PORT), '--strictPort'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], shell: true });
web.on('exit', (code) => process.exit(code ?? 1));
process.on('SIGINT', () => (web.kill(), process.exit(0)));

const ips = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
console.log('\nLugz is hosted on this computer. On the TV and phones (same Wi-Fi), open:');
for (const ip of ips.length ? ips : ['localhost']) console.log(`  http://${ip}:${WEB_PORT}`);
console.log('Keep this window open while you play. Ctrl+C stops it.\n');
