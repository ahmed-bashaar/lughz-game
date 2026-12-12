// Signalling server: puts devices in a room in touch so WebRTC can connect.
// It never sees game data. Usage: PORT=8787 node server/signal.mjs
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
const MAX_MSG = 64 * 1024;
const ID = /^[a-z0-9-]{4,40}$/i;
const rooms = new Map(); // code -> Map(id -> socket)

const wss = new WebSocketServer({ port: PORT, maxPayload: MAX_MSG });
wss.on('connection', (ws) => {
  let room, id;
  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === 'join' && !room && ID.test(m.room) && ID.test(m.id)) {
      room = m.room.toUpperCase();
      id = m.id;
      const members = rooms.get(room) ?? new Map();
      rooms.set(room, members);
      ws.send(JSON.stringify({ t: 'peers', ids: [...members.keys()].filter((x) => x !== id) }));
      members.get(id)?.close();
      members.set(id, ws);
    } else if (m.t === 'sig' && room && typeof m.to === 'string') {
      rooms.get(room)?.get(m.to)?.send(JSON.stringify({ t: 'sig', from: id, data: m.data }));
    }
  });
  ws.on('close', () => {
    const members = rooms.get(room);
    if (members?.get(id) === ws) members.delete(id);
    if (members?.size === 0) rooms.delete(room);
  });
});
console.log(`signal server on :${PORT}`);
