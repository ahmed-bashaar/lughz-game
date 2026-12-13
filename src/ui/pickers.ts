// Suggest and accuse, one choice per screen: who, then what (then where), then a summary to confirm.
// Both take the board's place, not a dialog, so the notebook stays in view beside or below them.
// The accusation is a different screen in a different colour, confirms only with a hold, and can be called off; a suggestion cannot.
import { ROOMS, SUSPECTS, WEAPONS, type Card, type Room, type Suspect, type Weapon } from '../game/data';
import type { Suggestion } from '../game/engine';
import { fmt, nameOf, t } from '../i18n';
import type { Images } from './board';
import { h } from './dom';
import { cardEl } from './game';
import { holdButton } from './hold';

type Step = { label: string; options: readonly Card[] };

/** `host` is where the picker stands in for the board; `watch` calls back whenever the notebook changes (circled cards), and returns how to stop. */
/** `expire` registers what to do when the candle clock runs out, and returns how to withdraw it. */
export type PickHelp = { host: HTMLElement; circled: (c: Card) => boolean; watch: (redraw: () => void) => () => void; expire?: (fn: () => void) => () => void };

function stepper(images: Images, cls: string, title: string, steps: Step[], { host, circled, watch, expire }: PickHelp, cancel: boolean,
  summary: (picks: Card[], close: (v: Card[] | null) => void) => Node[]): Promise<Card[] | null> {
  return new Promise((resolve) => {
    const picks: Card[] = [];
    let at = 0;
    const box = h('div', { class: `stepper docked ${cls}` });
    const close = (v: Card[] | null) => (stop(), unexpire?.(), box.remove(), resolve(v));
    const draw = () => {
      const step = steps[at];
      const head = [h('h3', {}, title), h('small', { class: 'step-of' }, fmt('stepOf', { n: Math.min(at + 1, steps.length), m: steps.length }))];
      // Back a step to change a pick; the accusation can also be called off.
      const nav = (at > 0 || cancel) && h('div', { class: 'actions' },
        at > 0 && h('button', { type: 'button', onclick: () => (at--, draw()) }, t('back')),
        cancel && h('button', { type: 'button', onclick: () => close(null) }, t('cancel')));
      box.replaceChildren(...(step
        ? [...head, h('h4', {}, step.label),
            h('div', { class: 'cards pick' }, step.options.map((c) =>
              cardEl(c, images, () => ((picks[at] = c), at++, draw()), `${picks[at] === c ? 'sel' : ''} ${circled(c) ? 'circled' : ''}`))),
            nav || '']
        : [...head, ...summary(picks, close), nav || '']));
      box.classList.remove('turn-in');
      void box.offsetWidth; // restart the slide-in for each screen
      box.classList.add('turn-in');
    };
    draw();
    const stop = watch(draw); // circling a card in the notebook marks it here at once
    // Out of time: an accusation is called off; a suggestion goes ahead, its missing picks made at random.
    const unexpire = expire?.(() => close(cancel ? null : steps.map((st, i) => picks[i] ?? st.options[Math.floor(Math.random() * st.options.length)])));
    host.append(box);
  });
}

export async function pickSuggestion(images: Images, room: Room, help: PickHelp) {
  const v = await stepper(images, 'suggest', fmt('suggestIn', { r: nameOf(room) }),
    [{ label: t('whoDidIt'), options: SUSPECTS }, { label: t('withWhat'), options: WEAPONS }], help, false,
    (p, close) => [
      h('div', { class: 'cards summary' }, [...p, room].map((c) => cardEl(c, images))),
      h('button', { class: 'primary confirm', type: 'button', onclick: () => close(p) }, t('suggest')),
    ]);
  return v && { suspect: v[0] as Suspect, weapon: v[1] as Weapon };
}

export async function pickAccusation(images: Images, help: PickHelp): Promise<Suggestion | null> {
  const v = await stepper(images, 'solve', t('solveTitle'),
    [{ label: t('whoDidIt'), options: SUSPECTS }, { label: t('withWhat'), options: WEAPONS }, { label: t('where'), options: ROOMS }], help, true,
    (p, close) => [
      h('div', { class: 'cards summary' }, p.map((c) => cardEl(c, images))),
      h('p', { class: 'warn' }, t('accuseWarn')),
      holdButton(t('holdToAccuse'), 1500, () => close(p), 'danger confirm'),
    ]);
  return v && { suspect: v[0] as Suspect, weapon: v[1] as Weapon, room: v[2] as Room };
}
