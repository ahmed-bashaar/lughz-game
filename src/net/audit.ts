// End-of-game check: with every key public, replay the deal and every claim.
import { isRoom, isSuspect, isWeapon, type Card } from '../game/data';
import { matching } from '../game/engine';
import { commit, hexScalar, lock, pointCard, unlock } from './crypto';
import type { RoomState } from './room';

export type Issue = { seat: number; what: 'shuffle' | 'deal' | 'refute' | 'pass' | 'accuse' | 'missing' };
export type AuditResult = { issues: Issue[]; hands: Card[][]; envelope: (Card | undefined)[] };

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function auditRoom(rs: RoomState): AuditResult {
  const n = rs.seats.length;
  const d = rs.deck!;
  const issues: Issue[] = [];
  const keys = rs.seats.map((_, s) => rs.audit[s] ?? rs.revealed[s]);
  keys.forEach((k, s) => !k && issues.push({ seat: s, what: 'missing' }));
  const k1 = keys.map((k) => (k ? hexScalar(k.k1) : 0n));
  const k2 = keys.map((k) => (k ? hexScalar(k.k2) : 0n));
  const has = (s: number) => !!keys[s];

  for (let s = 0; s < n; s++) {
    if (!has(s)) continue;
    const a = d.r1[s];
    const b = d.r1[s + 1];
    const ok1 = (['s', 'w', 'r'] as const).every((c) => sameSet(a[c].map((h) => lock(h, k1[s])), b[c]));
    const ok2 = sameSet(d.r2[s].map((h) => lock(h, k2[s])), d.r2[s + 1]);
    const ok3 = d.u[s].every((h, pos) => d.u[s + 1][pos] === (pos % n === s ? h : unlock(unlock(h, k2[s]), k1[s])));
    if (!ok1 || !ok2) issues.push({ seat: s, what: 'shuffle' });
    if (!ok3) issues.push({ seat: s, what: 'deal' });
  }

  const allKeys = keys.every(Boolean);
  const envelope = allKeys ? d.envelope!.map((h) => pointCard(k1.reduce((x, k) => unlock(x, k), h))) : [];
  const hands: Card[][] = rs.seats.map(() => []);
  d.u[n]?.forEach((h, pos) => {
    const s = pos % n;
    const c = has(s) ? pointCard(unlock(unlock(h, k2[s]), k1[s])) : undefined;
    if (c) hands[s].push(c);
    else if (has(s)) issues.push({ seat: s, what: 'deal' });
  });
  if (allKeys) {
    const all = [...hands.flat(), ...envelope];
    const okEnv = isSuspect(envelope[0] ?? '') && isWeapon(envelope[1] ?? '') && isRoom(envelope[2] ?? '');
    if (!okEnv || new Set(all).size !== 21) issues.push({ seat: -1, what: 'deal' });
  }

  const log = rs.game!.log;
  for (const r of rs.refutes) {
    if (!has(r.seat)) continue;
    const sug = log[r.at];
    if (sug?.t !== 'suggest') continue;
    const can = matching(hands[r.seat], sug.s);
    if (r.commit === undefined) {
      if (rs.revealed[r.seat] && rs.autoShown.some((a) => a.at === r.at)) continue;
      if (can.length) issues.push({ seat: r.seat, what: 'pass' });
    } else {
      const proof = rs.audit[r.seat]?.refutes.find((x) => x.at === r.at);
      if (!proof && rs.revealed[r.seat]) continue; // left since: its proof went with it
      if (!proof || commit(proof.card, proof.nonce) !== r.commit || !can.includes(proof.card)) issues.push({ seat: r.seat, what: 'refute' });
    }
  }
  if (allKeys) {
    for (const e of log) {
      if (e.t !== 'accuse') continue;
      const right = e.s.suspect === envelope[0] && e.s.weapon === envelope[1] && e.s.room === envelope[2];
      if (right !== e.correct) issues.push({ seat: e.p, what: 'accuse' });
    }
  }
  return { issues, hands, envelope };
}
