// Suggest and accuse, one choice per screen: who, then what (then where), then a summary to confirm.
// The accusation is a different screen in a different colour, and confirms only with a hold.
import { ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from '../game/data';
import type { Suggestion } from '../game/engine';
import { fmt, nameOf, t } from '../i18n';
import type { Images } from './board';
import { h, modal } from './dom';
import { cardEl } from './game';
import { holdButton } from './hold';

type Step = { label: string; options: readonly Card[] };

/** `notebook` opens the player's notebook over the picker; `notesClosed` resolves the next time it closes, however it was opened. */
export type PickHelp = { circled: (c: Card) => boolean; notebook: () => void; notesClosed: () => Promise<void> };

function stepper(images: Images, cls: string, title: string, steps: Step[], { circled, notebook, notesClosed }: PickHelp,
  summary: (picks: Card[], close: (v: Card[] | null) => void) => Node[]): Promise<Card[] | null> {
  return modal<Card[] | null>((close) => {
    const picks: Card[] = [];
    let at = 0;
    const box = h('div', { class: `stepper ${cls}` });
    const draw = () => {
      const step = steps[at];
      const head = [h('h3', {}, title), h('small', { class: 'step-of' }, fmt('stepOf', { n: Math.min(at + 1, steps.length), m: steps.length }))];
      const nav = h('div', { class: 'actions' },
        h('button', { class: 'open-notes', type: 'button', onclick: notebook }, t('tabNotes')),
        h('button', { type: 'button', onclick: () => close(null) }, t('cancel')));
      box.replaceChildren(...(step
        ? [...head, h('h4', {}, step.label),
            h('div', { class: 'cards pick' }, step.options.map((c) =>
              cardEl(c, images, () => ((picks[at] = c), at++, draw()), `${picks[at] === c ? 'sel' : ''} ${circled(c) ? 'circled' : ''}`))),
            nav]
        : [...head, ...summary(picks, close), nav]));
      box.classList.remove('turn-in');
      void box.offsetWidth; // restart the slide-in for each screen
      box.classList.add('turn-in');
    };
    draw();
    // Circled cards change in the notebook: redraw each time it closes, while this picker is open.
    const watch = (): unknown => notesClosed().then(() => box.isConnected && (draw(), watch()));
    watch();
    return box;
  }).then((v) => v ?? null);
}

export async function pickSuggestion(images: Images, room: Room, help: PickHelp) {
  const v = await stepper(images, 'suggest', fmt('suggestIn', { r: nameOf(room) }),
    [{ label: t('whoDidIt'), options: SUSPECTS }, { label: t('withWhat'), options: WEAPONS }], help,
    (p, close) => [
      h('div', { class: 'cards summary' }, [...p, room].map((c) => cardEl(c, images))),
      h('button', { class: 'primary confirm', type: 'button', onclick: () => close(p) }, t('suggest')),
    ]);
  return v && { suspect: v[0] as Suspect, weapon: v[1] as Weapon };
}

export async function pickAccusation(images: Images, help: PickHelp): Promise<Suggestion | null> {
  const v = await stepper(images, 'solve', t('solveTitle'),
    [{ label: t('whoDidIt'), options: SUSPECTS }, { label: t('withWhat'), options: WEAPONS }, { label: t('where'), options: ROOMS }], help,
    (p, close) => [
      h('div', { class: 'cards summary' }, p.map((c) => cardEl(c, images))),
      h('p', { class: 'warn' }, t('accuseWarn')),
      holdButton(t('holdToAccuse'), 1500, () => close(p), 'danger confirm'),
    ]);
  return v && { suspect: v[0] as Suspect, weapon: v[1] as Weapon, room: v[2] as Room };
}
