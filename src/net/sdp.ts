// Shrinks a data-channel-only SDP to the few fields WebRTC needs, so it fits a
// QR code that a phone camera reads easily, and rebuilds it on the other side.

type Compact = { u: string; p: string; f: string; c: string[]; s: string };

export function compress(sdp: string): string {
  const get = (re: RegExp) => sdp.match(re)?.[1] ?? '';
  const c = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (host|srflx|relay)/gm)].map(
    (m) => `${m[1]} ${m[2]} ${m[3][0]}`,
  );
  const fp = get(/^a=fingerprint:sha-256 (\S+)/m).replace(/:/g, '');
  const f = btoa(String.fromCharCode(...(fp.match(/../g) ?? []).map((h) => parseInt(h, 16))));
  const out: Compact = { u: get(/^a=ice-ufrag:(\S+)/m), p: get(/^a=ice-pwd:(\S+)/m), f, c, s: get(/^a=setup:(\S+)/m) };
  return JSON.stringify(out);
}

export function expand(packed: string): string {
  const x: Compact = JSON.parse(packed);
  const fp = [...atob(x.f)].map((ch) => ch.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join(':');
  const types: Record<string, string> = { h: 'host', s: 'srflx', r: 'relay' };
  const cands = x.c.map((c, i) => {
    const [addr, port, t] = c.split(' ');
    const extra = types[t] === 'host' ? '' : ' raddr 0.0.0.0 rport 0';
    return `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${addr} ${port} typ ${types[t]}${extra}`;
  });
  return [
    'v=0',
    `o=- ${Date.now()} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    ...cands,
    `a=ice-ufrag:${x.u}`,
    `a=ice-pwd:${x.p}`,
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${x.s}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    '',
  ].join('\r\n');
}
