import { describe, expect, it } from 'vitest';
import { apply, newGame, type State } from '../game/engine';
import { autoAnswer, turnStep } from './steps';

// Seats follow suspect order: qurmuz (0), fayruz (1), banafsaj (2).
const game = () => newGame([{ id: 'a', suspect: 'banafsaj' }, { id: 'b', suspect: 'qurmuz' }, { id: 'c', suspect: 'fayruz' }]);
const sg = { suspect: 'lulu', weapon: 'khanjar', room: 'diwan' } as const;

describe('turnStep', () => {
  it('offers only the roll at the start of a turn; solving the case waits for the end', () => {
    expect(turnStep(game(), 0)).toEqual({ primary: 'roll', secondary: [], solve: false, pickSquare: false });
  });
  it('offers no trapdoor button: the tunnel is a move after the roll', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'maktaba' };
    expect(turnStep(s, 0)).toEqual({ primary: 'roll', secondary: [], solve: false, pickSquare: false });
  });
  it('offers no suggestion before the roll, even when summoned into a room', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'diwan' };
    s.summoned.qurmuz = true;
    expect(turnStep(s, 0)).toEqual({ primary: 'roll', secondary: [], solve: false, pickSquare: false });
  });
  it('asks for a square after the roll, with nothing else on offer', () => {
    const s = apply(game(), 0, { t: 'roll', value: 3 });
    expect(turnStep(s, 0)).toMatchObject({ pickSquare: true, solve: false });
    expect(turnStep(s, 0)!.primary).toBeUndefined();
  });
  it('offers the suggestion first after entering a room', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    expect(turnStep(s, 0)).toEqual({ secondary: [], solve: false, pickSquare: false }); // no button: the picker opens by itself
  });
  it('offers the end of the turn, or solving the case, after a move into the hall', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 2 });
    s = apply(s, 0, { t: 'move', to: { x: 11, y: 8 } });
    expect(turnStep(s, 0)).toEqual({ primary: 'end', secondary: [], solve: true, pickSquare: false });
  });
  it('offers the end of the turn once a suggestion is answered', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'khanjar' });
    s = apply(s, 1, { t: 'refute', shown: true });
    expect(turnStep(s, 0)).toMatchObject({ primary: 'end', solve: true });
  });
  it('offers nothing to someone else, or while answers are awaited', () => {
    expect(turnStep(game(), 1)).toBeNull();
    let s: State = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'khanjar' });
    expect(turnStep(s, 0)).toBeNull();
  });
});

describe('autoAnswer', () => {
  it('passes with no matching card, even with an empty hand', () => {
    expect(autoAnswer([], sg)).toEqual({ kind: 'pass' });
    expect(autoAnswer(['sayf', 'matbakh'], sg)).toEqual({ kind: 'pass' });
  });
  it('lets the player pick even a lone matching card: showing it at once would give it away', () => {
    expect(autoAnswer(['sayf', 'diwan'], sg)).toEqual({ kind: 'choose', cards: ['diwan'] });
  });
  it('lets the player choose between two matching cards', () => {
    expect(autoAnswer(['lulu', 'diwan', 'sayf'], sg)).toEqual({ kind: 'choose', cards: ['lulu', 'diwan'] });
  });
});
