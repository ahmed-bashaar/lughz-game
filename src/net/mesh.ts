// WebRTC full mesh. Signals go through the WebSocket server when there is one,
// otherwise through already-linked peers (offline rooms paired by QR).
import type { Msg, Net } from './room';
import { randHex } from './crypto';

const HB_MS = 1000;
const DEAD_MS = 3500;
const ICE_WAIT_MS = 2500;

type Link = { pc: RTCPeerConnection; dc: RTCDataChannel; up: boolean; last: number; offering: boolean };
type Sig = { kind: 'offer' | 'answer'; sdp: string };

export interface Signaler {
  send(to: string, data: Sig): void;
  onSignal?: (from: string, data: Sig) => void;
  close?(): void;
  status?(): string;
}

export class Mesh implements Net {
  private links = new Map<string, Link>();
  private msgSubs: ((from: string, m: Msg) => void)[] = [];
  private peerSubs: ((id: string, up: boolean) => void)[] = [];
  private seenSig = new Set<string>();
  private pendingManual?: Link;
  private found = { mine: new Set<string>(), theirs: new Set<string>() }; // address kinds seen: host, srflx (STUN), relay (TURN)
  signaler?: Signaler;

  private timer: ReturnType<typeof setInterval>;

  constructor(readonly id: string, private ice: RTCIceServer[] = []) {
    this.timer = setInterval(() => this.tick(), HB_MS);
  }

  /** Leave for good: links, heartbeat and the signalling socket. */
  close() {
    clearInterval(this.timer);
    for (const [id, l] of this.links) this.drop(id, l);
    this.signaler?.close?.();
  }

  /** Temporary: what the connecting screen shows while online joining is being debugged. */
  diag() {
    return [
      `server: ${this.signaler?.status?.() ?? 'none'}`,
      `turn servers: ${this.ice.filter((s) => [s.urls].flat().some((u) => u.startsWith('turn'))).length}`,
      `links: ${[...this.links.values()].map((l) => `${l.pc.connectionState}/${l.pc.iceConnectionState}`).join(', ') || 'none'}`,
      `this device: ${[...this.found.mine].join(' ') || '-'}`,
      `other device: ${[...this.found.theirs].join(' ') || '-'}`,
      this.error && `error: ${this.error}`,
    ].filter(Boolean).join('\n');
  }
  private kinds(sdp: string, into: Set<string>) {
    for (const m of sdp.matchAll(/ typ (\w+)/g)) into.add(m[1]);
  }

  peers() {
    return [...this.links].filter(([, l]) => l.up).map(([id]) => id);
  }
  send(to: string, msg: Msg) {
    const l = this.links.get(to);
    if (l?.dc.readyState === 'open') l.dc.send(JSON.stringify(msg));
  }
  onMessage(cb: (from: string, m: Msg) => void) {
    this.msgSubs.push(cb);
  }
  onPeer(cb: (id: string, up: boolean) => void) {
    this.peerSubs.push(cb);
  }

  error = '';
  async connect(id: string) {
    try {
      await this.dial(id);
    } catch (e) {
      this.error = String(e); // shown on the connecting screen
    }
  }
  private async dial(id: string) {
    const cur = this.links.get(id);
    if (cur && cur.pc.connectionState !== 'failed' && cur.pc.connectionState !== 'closed') return;
    const l = this.newLink(id, true);
    const sdp = await this.localDescription(l.pc, () => l.pc.createOffer());
    this.signal(id, { kind: 'offer', sdp });
  }

  // ----- manual pairing (QR) -----
  /** Start an offer for an unknown newcomer; returns SDP to show as a QR. */
  async manualOffer(): Promise<string> {
    this.pendingManual?.pc.close();
    const l = this.newLink('', true);
    this.pendingManual = l;
    return this.localDescription(l.pc, () => l.pc.createOffer());
  }
  /** The newcomer answers an offer read from a QR; returns SDP to show back. */
  async manualAnswer(from: string, sdp: string): Promise<string> {
    const l = this.newLink(from, false);
    await l.pc.setRemoteDescription({ type: 'offer', sdp });
    return this.localDescription(l.pc, () => l.pc.createAnswer());
  }
  /** The in-game device reads the newcomer's answer. */
  async manualAccept(from: string, sdp: string) {
    const l = this.pendingManual;
    if (!l) throw new Error('no pending offer');
    this.pendingManual = undefined;
    this.links.get(from)?.pc.close();
    this.bind(from, l);
    await l.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  // ----- signalling -----
  private signal(to: string, data: Sig) {
    if (this.signaler) return this.signaler.send(to, data);
    const m: Msg = { t: 'sig', to, from: this.id, mid: randHex(), data };
    for (const p of this.peers()) this.send(p, m);
  }

  async handleSignal(from: string, data: Sig) {
    this.kinds(data.sdp, this.found.theirs);
    if (data.kind === 'offer') {
      const cur = this.links.get(from);
      // Both sides dialled: the lower id keeps its own offer.
      if (cur?.offering && cur.pc.signalingState === 'have-local-offer' && this.id < from) return;
      cur?.pc.close();
      const l = this.newLink(from, false);
      await l.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      const sdp = await this.localDescription(l.pc, () => l.pc.createAnswer());
      this.signal(from, { kind: 'answer', sdp });
    } else {
      const l = this.links.get(from);
      if (l?.pc.signalingState === 'have-local-offer') await l.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
    }
  }

  private onData(from: string, raw: string) {
    let m: Msg;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.t === 'hb') return;
    if (m.t === 'sig') {
      if (this.seenSig.has(m.mid)) return;
      this.seenSig.add(m.mid);
      if (m.to === this.id) void this.handleSignal(m.from, m.data as Sig);
      else this.send(m.to, m); // one hop: relay only to a direct link
      return;
    }
    this.msgSubs.forEach((f) => f(from, m));
  }

  // ----- links -----
  private newLink(id: string, offering: boolean): Link {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const dc = pc.createDataChannel('lugz', { negotiated: true, id: 0 });
    const l: Link = { pc, dc, up: false, last: Date.now(), offering };
    if (id) this.bind(id, l);
    return l;
  }

  private bind(id: string, l: Link) {
    this.links.set(id, l);
    l.dc.onopen = () => this.mark(id, l, true);
    l.dc.onclose = () => this.drop(id, l);
    l.dc.onmessage = (e) => {
      l.last = Date.now();
      if (!l.up) this.mark(id, l, true);
      this.onData(id, e.data);
    };
    l.pc.onconnectionstatechange = () => {
      if (l.pc.connectionState === 'failed' || l.pc.connectionState === 'closed') this.drop(id, l);
    };
  }

  private mark(id: string, l: Link, up: boolean) {
    if (this.links.get(id) !== l || l.up === up) return;
    l.up = up;
    l.last = Date.now();
    this.peerSubs.forEach((f) => f(id, up));
  }
  private drop(id: string, l: Link) {
    this.mark(id, l, false);
    if (this.links.get(id) === l) this.links.delete(id);
    l.pc.close();
  }

  private tick() {
    const now = Date.now();
    for (const [id, l] of this.links) {
      if (l.dc.readyState === 'open') l.dc.send('{"t":"hb"}');
      if (l.up && now - l.last > DEAD_MS) this.mark(id, l, false);
    }
  }

  /** Full SDP once ICE gathering is done (no trickle: one message, QR-friendly). */
  private async localDescription(pc: RTCPeerConnection, make: () => Promise<RTCSessionDescriptionInit>) {
    await pc.setLocalDescription(await make());
    await new Promise<void>((done) => {
      if (pc.iceGatheringState === 'complete') return done();
      const t = setTimeout(done, ICE_WAIT_MS);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(t);
          done();
        }
      });
    });
    this.kinds(pc.localDescription!.sdp, this.found.mine);
    return pc.localDescription!.sdp;
  }
}
