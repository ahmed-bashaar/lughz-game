// Client for the signalling server: room membership and offer/answer relay only.
import type { Mesh, Signaler } from './mesh';

export function wsSignaler(url: string, room: string, mesh: Mesh, onPeers: (ids: string[]) => void): Signaler & { close(): void } {
  let ws: WebSocket;
  let closed = false;
  const queue: string[] = [];
  let peers = 0;
  const open = () => {
    ws = new WebSocket(url);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'join', room, id: mesh.id }));
      queue.splice(0).forEach((m) => ws.send(m));
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'peers') onPeers(m.ids), (peers = m.ids.length);
      else if (m.t === 'sig') mesh.handleSignal(m.from, m.data).catch((err) => (mesh.error = String(err)));
    };
    ws.onclose = (e) => !closed && e.code !== 4000 && setTimeout(open, 2000); // 4000: this id opened elsewhere (another tab)
  };
  open();
  return {
    send(to, data) {
      const m = JSON.stringify({ t: 'sig', to, data });
      if (ws.readyState === WebSocket.OPEN) ws.send(m);
      else queue.push(m);
    },
    status() {
      return `${['connecting', 'open', 'closing', 'closed'][ws.readyState]}, ${peers} other(s) in room`;
    },
    close() {
      closed = true;
      ws.close();
    },
  };
}
