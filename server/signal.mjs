// Signalling server on its own port, for `npm run dev`. Usage: PORT=8787 node server/signal.mjs
import { WebSocketServer } from 'ws';
import { onConnection, wsOptions } from './rooms.mjs';

const PORT = Number(process.env.PORT || 8787);
new WebSocketServer({ port: PORT, ...wsOptions }).on('connection', onConnection);
console.log(`signal server on :${PORT}`);
