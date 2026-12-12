import { expect, it } from 'vitest';
import { compress, expand } from './sdp';

const SDP = `v=0\r
o=- 4611731400430051336 2 IN IP4 127.0.0.1\r
s=-\r
t=0 0\r
a=group:BUNDLE 0\r
m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r
c=IN IP4 0.0.0.0\r
a=candidate:2999745851 1 udp 2122260223 4d0f2a6e-1d2c-4b5b-9d1a-0c6b2f9f1f00.local 54321 typ host generation 0 network-cost 999\r
a=candidate:842163049 1 udp 1686052607 203.0.113.7 61000 typ srflx raddr 0.0.0.0 rport 0 generation 0\r
a=ice-ufrag:abcd\r
a=ice-pwd:0123456789abcdefghijklmn\r
a=fingerprint:sha-256 AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89\r
a=setup:actpass\r
a=mid:0\r
a=sctp-port:5000\r
`;

it('round-trips the fields WebRTC needs, compactly', () => {
  const c = compress(SDP);
  expect(c.length).toBeLessThan(220);
  const out = expand(c);
  for (const line of [
    'a=ice-ufrag:abcd',
    'a=ice-pwd:0123456789abcdefghijklmn',
    'a=fingerprint:sha-256 AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89',
    'a=setup:actpass',
  ])
    expect(out).toContain(line);
  expect(out).toMatch(/4d0f2a6e-1d2c-4b5b-9d1a-0c6b2f9f1f00\.local 54321 typ host/);
  expect(out).toMatch(/203\.0\.113\.7 61000 typ srflx/);
});
