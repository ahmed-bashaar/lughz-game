import type { State, Pos } from '../game/engine';
import { store } from '../identity';
import { t } from '../i18n';
import { Board, type Images } from './board';
import type { Board3D } from './board3d';
import { h } from './dom';
import { hasGpu } from './gpu';

/** The board, in 3D by default with the flat 2D board as fallback and a toggle between them.
 * The 3D board loads lazily so the 2D one shows at once. `flatOnly` keeps it 2D with no toggle: a phone beside a TV,
 * or a device without a GPU. */
export class BoardView {
  readonly el: HTMLElement;
  highlights: Pos[] = [];
  onPick?: (p: Pos) => void;
  private flat: Board;
  private deep?: Board3D;
  private btn: HTMLButtonElement;
  private forced = false;

  private flatOnly: () => boolean;

  constructor(private getState: () => State, private images: Images, flatOnly = () => false) {
    const noGpu = !hasGpu();
    this.flatOnly = () => noGpu || flatOnly();
    this.flat = new Board(getState);
    this.flat.images = images;
    this.flat.onPick = (p) => this.onPick?.(p);
    this.btn = h('button', { class: 'board-toggle', onclick: () => this.use(this.deep ? '2d' : '3d') }) as HTMLButtonElement;
    this.el = h('div', { class: 'board-box' }, this.flat.canvas, this.btn);
    this.forced = this.flatOnly(); // a TV's controller never builds the 3D board: compiling it stalls the phone mid-deal
    this.use(this.forced || store.get('board') === '2d' ? '2d' : '3d', false);
  }

  is3D() {
    return !!this.deep;
  }

  draw() {
    if (this.flatOnly() !== this.forced) {
      this.forced = !this.forced;
      return this.use(this.forced || store.get('board') === '2d' ? '2d' : '3d', false);
    }
    const b = this.deep ?? this.flat;
    b.highlights = this.highlights;
    b.draw();
  }

  private show(mode: '2d' | '3d') {
    this.btn.textContent = mode === '3d' ? t('board2d') : t('board3d');
    this.btn.hidden = this.forced;
    this.el.replaceChildren(this.deep?.canvas ?? this.flat.canvas, this.btn);
    this.draw();
  }

  private use(mode: '2d' | '3d', remember = true) {
    if (remember) store.set('board', mode);
    if (mode === '2d' || this.flatOnly()) {
      this.deep = undefined; // its canvas leaves the page and it frees itself
      return this.show('2d');
    }
    this.show('2d');
    import('./board3d')
      .then(({ Board3D }) => {
        if (this.forced || this.flatOnly()) return; // the TV came online while it loaded
        const deep = new Board3D(this.getState, this.images);
        deep.onPick = (p) => this.onPick?.(p);
        this.deep = deep;
        this.show('3d');
      })
      .catch((e) => console.warn('3D board unavailable', e));
  }
}
