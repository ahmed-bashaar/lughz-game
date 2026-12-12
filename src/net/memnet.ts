// In-memory network for tests: links can be cut and nodes killed.
import type { Msg, Net } from './room';

export class Hub {
  nodes = new Map<string, MemNet>();
  links = new Set<string>();
  sent = 0;
  private key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  linked = (a: string, b: string) => this.links.has(this.key(a, b));
  link(a: string, b: string) {
    if (a === b || this.linked(a, b) || !this.nodes.has(a) || !this.nodes.has(b)) return;
    this.links.add(this.key(a, b));
    setTimeout(() => {
      this.nodes.get(a)?.fire(b, true);
      this.nodes.get(b)?.fire(a, true);
    });
  }
  cut(a: string, b: string) {
    if (!this.links.delete(this.key(a, b))) return;
    setTimeout(() => {
      this.nodes.get(a)?.fire(b, false);
      this.nodes.get(b)?.fire(a, false);
    });
  }
  kill(id: string) {
    for (const other of this.nodes.keys()) this.cut(id, other);
    this.nodes.delete(id);
  }
}

export class MemNet implements Net {
  private msgSubs: ((from: string, m: Msg) => void)[] = [];
  private peerSubs: ((id: string, up: boolean) => void)[] = [];
  constructor(readonly id: string, private hub: Hub) {
    hub.nodes.set(id, this);
  }
  peers() {
    return [...this.hub.nodes.keys()].filter((o) => this.hub.linked(this.id, o));
  }
  send(to: string, msg: Msg) {
    if (!this.hub.linked(this.id, to)) return;
    const copy = JSON.stringify(msg);
    this.hub.sent++;
    setTimeout(() => this.hub.linked(this.id, to) && this.hub.nodes.get(to)?.deliver(this.id, JSON.parse(copy)));
  }
  onMessage(cb: (from: string, m: Msg) => void) {
    this.msgSubs.push(cb);
  }
  onPeer(cb: (id: string, up: boolean) => void) {
    this.peerSubs.push(cb);
  }
  connect(id: string) {
    this.hub.link(this.id, id);
  }
  deliver(from: string, m: Msg) {
    this.msgSubs.forEach((f) => f(from, m));
  }
  fire(id: string, up: boolean) {
    this.peerSubs.forEach((f) => f(id, up));
  }
}
