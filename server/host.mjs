// Host a game on this computer for every device on the same Wi-Fi: serves the built game and the signalling socket.
// Usage: npm run host (from the project folder)
import { networkInterfaces } from 'node:os';

process.env.PORT ||= '4173';
await import('./web.mjs');

const ips = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
console.log('\nLughz is hosted on this computer. On the TV and phones (same Wi-Fi), open:');
for (const ip of ips.length ? ips : ['localhost']) console.log(`  http://${ip}:${process.env.PORT}`);
console.log('Keep this window open while you play. Ctrl+C stops it.\n');
