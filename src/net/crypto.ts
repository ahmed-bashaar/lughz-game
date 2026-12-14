// Mental-poker primitives on ristretto255: commutative locks (k·P), Shamir key
// backup, signatures and commitments.
import { ed25519, ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { ALL_CARDS, type Card } from '../game/data';

const P = ristretto255.Point;
const Fn = P.Fn;

export const randScalar = (): bigint => {
  for (;;) {
    const k = Fn.create(BigInt('0x' + bytesToHex(randomBytes(48))));
    if (k !== 0n) return k;
  }
};
export const scalarHex = (k: bigint) => k.toString(16);
export const hexScalar = (h: string) => Fn.create(BigInt('0x' + h));

const CARD_POINTS = new Map<string, Card>();
const POINT_OF = {} as Record<Card, string>;
for (const c of ALL_CARDS) {
  const h = ristretto255_hasher.hashToCurve(utf8ToBytes(`lughz:${c}`)).toHex();
  CARD_POINTS.set(h, c);
  POINT_OF[c] = h;
}
export const cardPoint = (c: Card) => POINT_OF[c];
export const pointCard = (h: string): Card | undefined => CARD_POINTS.get(h);

export const lock = (h: string, k: bigint) => P.fromHex(h).multiply(k).toHex();
export const unlock = (h: string, k: bigint) => P.fromHex(h).multiply(Fn.inv(k)).toHex();

// Shamir secret sharing over the scalar field. Shares are [x, y] with x = 1..n.
export function split(secret: bigint, n: number, t: number): [number, string][] {
  const coef = [secret, ...Array.from({ length: t - 1 }, randScalar)];
  return Array.from({ length: n }, (_, i) => {
    const x = BigInt(i + 1);
    let y = 0n;
    for (let j = coef.length - 1; j >= 0; j--) y = Fn.add(Fn.mul(y, x), coef[j]);
    return [i + 1, scalarHex(y)];
  });
}
export function combine(shares: [number, string][]): bigint {
  let s = 0n;
  for (const [xi, yi] of shares) {
    let num = 1n;
    let den = 1n;
    for (const [xj] of shares) {
      if (xj === xi) continue;
      num = Fn.mul(num, Fn.neg(BigInt(xj)));
      den = Fn.mul(den, Fn.sub(BigInt(xi), BigInt(xj)));
    }
    s = Fn.add(s, Fn.mul(hexScalar(yi), Fn.div(num, den)));
  }
  return s;
}

export const commit = (card: string, nonce: string) => bytesToHex(sha256(utf8ToBytes(`${card}|${nonce}`)));
export const nonce = () => bytesToHex(randomBytes(16));

export function keypair() {
  const { secretKey, publicKey } = ed25519.keygen();
  return { sk: bytesToHex(secretKey), pk: bytesToHex(publicKey) };
}
export const sign = (msg: string, sk: string) => bytesToHex(ed25519.sign(utf8ToBytes(msg), hexToBytes(sk)));
export const verify = (sig: string, msg: string, pk: string) => {
  try {
    return ed25519.verify(hexToBytes(sig), utf8ToBytes(msg), hexToBytes(pk));
  } catch {
    return false;
  }
};

/** Uniform pick in [0, n) from fresh randomness. */
export const randInt = (n: number) => Number(BigInt('0x' + bytesToHex(randomBytes(16))) % BigInt(n));
export const randHex = nonce;
export const hash = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
