// What a player can do now, and what the game answers for them when there is only one possible answer.
import { PASSAGES, type Card } from '../game/data';
import { inRoom, matching, type State, type Suggestion } from '../game/engine';

export type StepAction = 'roll' | 'passage' | 'suggest' | 'end';
/** One primary action per step; `solve` is the accusation, kept apart from the rest. */
export type Step = { primary?: StepAction; secondary: StepAction[]; solve: boolean; autoEnd: boolean; pickSquare: boolean };

export function turnStep(s: State, me: number): Step | null {
  if (s.turn !== me || s.phase === 'refute' || s.phase === 'over' || s.players[me].out) return null;
  const pos = s.tokens[s.players[me].suspect];
  const step: Step = { secondary: [], solve: true, autoEnd: false, pickSquare: false };
  switch (s.phase) {
    case 'start':
      step.primary = 'roll';
      if (inRoom(pos) && PASSAGES[pos.room]) step.secondary.push('passage');
      if (inRoom(pos) && s.summoned[s.players[me].suspect]) step.secondary.push('suggest');
      break;
    case 'move':
      return { ...step, solve: false, pickSquare: true };
    case 'act':
      // Nothing to decide outside a room you may suggest in: the turn ends by itself.
      if (inRoom(pos) && s.canSuggest) (step.primary = 'suggest'), step.secondary.push('end');
      else step.autoEnd = true;
      break;
    case 'post':
      step.primary = 'end';
      break;
  }
  return step;
}

export type Answer = { kind: 'pass' } | { kind: 'show'; card: Card } | { kind: 'choose'; cards: Card[] };

export function autoAnswer(hand: readonly Card[], sg: Suggestion): Answer {
  const cards = matching(hand, sg);
  return !cards.length ? { kind: 'pass' } : cards.length === 1 ? { kind: 'show', card: cards[0] } : { kind: 'choose', cards };
}
