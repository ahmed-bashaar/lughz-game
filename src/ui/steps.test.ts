import { describe, expect, it } from 'vitest';
import { apply, newGame, type State } from '../game/engine';
import { autoAnswer, turnStep } from './steps';

// Seats follow suspect order: qurmuz (0), fayruz (1), banafsaj (2).
const game = () => newGame([{ id: 'a', suspect: 'banafsaj' }, { id: 'b', suspect: 'qurmuz' }, { id: 'c', suspect: 'fayruz' }]);
const sg = { suspect: 'lulu', weapon: 'khanjar', room: 'diwan' } as const;

describe('turnStep', () => {
  it('offers only the roll at the start of a turn in the hall', () => {
    expect(turnStep(game(), 0)).toEqual({ primary: 'roll', secondary: [], solve: true, autoEnd: false, pickSquare: false });
  });
  it('offers the trapdoor in a room that has one', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'maktaba' };
    expect(turnStep(s, 0)!.secondary).toContain('passage');
  });
  it('offers a suggestion to a player summoned into a room', () => {
    const s = game();
    s.tokens.qurmuz = { room: 'diwan' };
    s.summoned.qurmuz = true;
    expect(turnStep(s, 0)!.secondary).toContain('suggest');
  });
  it('asks for a square after the roll, with nothing else on offer', () => {
    const s = apply(game(), 0, { t: 'roll', value: 3 });
    expect(turnStep(s, 0)).toMatchObject({ pickSquare: true, solve: false, autoEnd: false });
    expect(turnStep(s, 0)!.primary).toBeUndefined();
  });
  it('offers the suggestion first after entering a room', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    expect(turnStep(s, 0)).toEqual({ primary: 'suggest', secondary: ['end'], solve: true, autoEnd: false, pickSquare: false });
  });
  it('ends the turn by itself after a move into the hall', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 2 });
    s = apply(s, 0, { t: 'move', to: { x: 11, y: 8 } });
    expect(turnStep(s, 0)).toMatchObject({ autoEnd: true });
    expect(turnStep(s, 0)!.primary).toBeUndefined();
  });
  it('offers the end of the turn once a suggestion is answered', () => {
    let s: State = apply(game(), 0, { t: 'roll', value: 5 });
    s = apply(s, 0, { t: 'move', to: { room: 'diwan' } });
    s = apply(s, 0, { t: 'suggest', suspect: 'lulu', weapon: 'khanjar' });
    s = apply(s, 1, { t: 'refute', shown: true });
    expect(turnStep(s, 0)).toMatchObject({ primary: 'end', solve: true, autoEnd: false });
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
  it('shows the only matching card', () => {
    expect(autoAnswer(['sayf', 'diwan'], sg)).toEqual({ kind: 'show', card: 'diwan' });
  });
  it('lets the player choose between two matching cards', () => {
    expect(autoAnswer(['lulu', 'diwan', 'sayf'], sg)).toEqual({ kind: 'choose', cards: ['lulu', 'diwan'] });
  });
});
