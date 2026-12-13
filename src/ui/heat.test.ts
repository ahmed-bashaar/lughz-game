import { expect, test } from 'vitest';
import { newGame, type Event, type State } from '../game/engine';
import { caseFile, face, heat } from './heat';

const base = () => newGame(['qurmuz', 'kahraman', 'lulu'].map((s, i) => ({ id: `p${i}`, suspect: s as 'qurmuz' })));
const sg = { suspect: 'lulu', weapon: 'khanjar', room: 'maktaba' } as const;
const withLog = (log: Event[], more: Partial<State> = {}): State => ({ ...base(), log, ...more });
const suggest: Event = { t: 'suggest', p: 0, s: sg };

test('heat rises with rounds of suggestions and jumps on an unanswered one or an accusation', () => {
  expect(heat(withLog([]))).toBe(0);
  expect(heat(withLog([suggest, suggest]))).toBe(0);
  expect(heat(withLog([suggest, suggest, suggest]))).toBe(1);
  expect(heat(withLog([suggest, { t: 'noRefute', p: 0 }]))).toBe(2);
  expect(heat(withLog([{ t: 'accuse', p: 0, s: sg, correct: false }]))).toBe(2);
});

test('a named suspect is nervous until answered, and cornered once caught or out', () => {
  expect(face(withLog([suggest], { phase: 'refute' }), 'lulu')).toBe('nervous');
  expect(face(withLog([suggest, { t: 'show', p: 1, to: 0 }], { phase: 'post' }), 'lulu')).toBe('');
  expect(face(withLog([suggest, { t: 'noRefute', p: 0 }], { phase: 'post' }), 'lulu')).toBe('nervous');
  expect(face(withLog([suggest], { phase: 'refute' }), 'qurmuz')).toBe('');
  expect(face(withLog([{ t: 'accuse', p: 0, s: sg, correct: true }]), 'lulu')).toBe('cornered');
  const out = base();
  out.players[1].out = true;
  expect(face(out, 'kahraman')).toBe('cornered');
});

test('the case file keeps the first suggestion and the last four beats', () => {
  const wrong: Event = { t: 'accuse', p: 1, s: sg, correct: false };
  const file = caseFile(withLog([suggest, { t: 'noRefute', p: 0 }, wrong, wrong, wrong, { t: 'accuse', p: 2, s: sg, correct: true }]));
  expect(file).toHaveLength(5);
  expect(file[0].e).toBe(suggest);
  expect(file.at(-1)).toMatchObject({ who: 'lulu', pose: 'caught' });
  expect(file[1]).toMatchObject({ who: 'kahraman', pose: 'defeated' });
});
