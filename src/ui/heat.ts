// The night only gets hotter. Everything that builds tension (music, light, faces, the recap) reads these, so it rises as one.
// Public log only: no hand or envelope is consulted, so nothing here can leak.
import type { Suspect } from '../game/data';
import type { Event, State, Suggestion } from '../game/engine';

/** 0 calm, 1 tense (a round of suggestions made), 2 climax (a suggestion nobody answered, an accusation, or three rounds). */
export function heat(s: State): 0 | 1 | 2 {
  const n = s.log.filter((e) => e.t === 'suggest').length;
  if (n >= s.players.length * 3 || s.log.some((e) => e.t === 'noRefute' || e.t === 'accuse')) return 2;
  return n >= s.players.length ? 1 : 0;
}

export type Face = '' | 'nervous' | 'cornered';
/** A suspect's face: cornered once caught or out of the game, nervous while named in a suggestion nobody has answered. */
export function face(s: State, who: Suspect): Face {
  const right = s.log.find((e) => e.t === 'accuse' && e.correct) as { s: Suggestion } | undefined;
  if (right?.s.suspect === who || s.players.some((p) => p.out && p.suspect === who)) return 'cornered';
  const at = s.log.findLastIndex((e) => e.t === 'suggest');
  const last = s.log[at] as { s: Suggestion } | undefined;
  if (last?.s.suspect !== who) return '';
  return s.phase === 'refute' || s.log.slice(at).some((e) => e.t === 'noRefute') ? 'nervous' : '';
}

export type Beat = { e: Event; s: Suggestion; who: Suspect; pose: 'sneak' | 'caught' | 'defeated' };
/** The night in at most five beats: the first suggestion, then the latest unanswered suggestions and accusations. */
export function caseFile(s: State): Beat[] {
  const out: Beat[] = [];
  let last: Suggestion | undefined;
  for (const e of s.log) {
    if (e.t === 'suggest') {
      if (!last) out.push({ e, s: e.s, who: e.s.suspect, pose: 'sneak' });
      last = e.s;
    } else if (e.t === 'noRefute' && last) out.push({ e, s: last, who: last.suspect, pose: 'sneak' });
    else if (e.t === 'accuse') out.push({ e, s: e.s, who: e.correct ? e.s.suspect : s.players[e.p].suspect, pose: e.correct ? 'caught' : 'defeated' });
  }
  return out.length > 5 ? [out[0], ...out.slice(-4)] : out;
}
