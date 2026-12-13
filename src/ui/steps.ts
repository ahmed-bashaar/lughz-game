// What a player can do now, and what the game answers for them when there is only one possible answer.
import type { Card } from '../game/data';
import { canAccuse, inRoom, matching, type State, type Suggestion } from '../game/engine';
import type { Session } from '../session';

export type StepAction = 'roll' | 'suggest' | 'end';
/** One primary action per step; `solve` is the accusation, kept apart and offered only at the end of a turn. */
export type Step = { primary?: StepAction; secondary: StepAction[]; solve: boolean; pickSquare: boolean };

export function turnStep(s: State, me: number): Step | null {
  if (s.turn !== me || s.phase === 'refute' || s.phase === 'over' || s.players[me].out) return null;
  const pos = s.tokens[s.players[me].suspect];
  const step: Step = { secondary: [], solve: false, pickSquare: false };
  switch (s.phase) {
    case 'start':
      step.primary = 'roll';
      if (inRoom(pos) && s.summoned[s.players[me].suspect]) step.secondary.push('suggest');
      break;
    case 'move':
      return { ...step, pickSquare: true };
    case 'act':
      step.solve = canAccuse(s);
      step.primary = inRoom(pos) && s.canSuggest ? 'suggest' : 'end'; // entering a room means suggesting
      break;
    case 'post':
      step.solve = true;
      step.primary = 'end';
      break;
  }
  return step;
}

export type Answer = { kind: 'pass' } | { kind: 'choose'; cards: Card[] };

/** With no matching card the answer is a pass (public anyway). With one or more the player always picks: showing a lone
 * card at once would tell the table it was the only one. */
export function autoAnswer(hand: readonly Card[], sg: Suggestion): Answer {
  const cards = matching(hand, sg);
  return cards.length ? { kind: 'choose', cards } : { kind: 'pass' };
}

/** Passes for `sess.me` when they hold none of the suggested cards. Returns whether it did. */
export async function autoRefute(sess: Session): Promise<boolean> {
  const s = sess.state;
  if (s.phase !== 'refute' || s.suggestion!.refuter !== sess.me) return false;
  const a = autoAnswer(sess.hand(), s.suggestion!);
  if (a.kind === 'choose') return false;
  await sess.send({ t: 'refute', card: null });
  return true;
}
