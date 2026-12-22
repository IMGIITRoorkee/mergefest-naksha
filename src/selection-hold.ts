/**
 * Keeps the opened place and the dropped pin off the map while the place
 * editor is open, so the map is clear for placing the editor's pin. The
 * address can still change meanwhile, with Back or a link. What it says then
 * is shown once the editor closes.
 */
export class SelectionHold {
  #held = false;
  readonly #clear: () => void;
  readonly #show: () => void;

  /** `clear` takes the place and pin off the map. `show` shows what the address says. */
  constructor(clear: () => void, show: () => void) {
    this.#clear = clear;
    this.#show = show;
  }

  /** Call when the editor opens. */
  start(): void {
    this.#held = true;
    this.#clear();
  }

  /** Call when the address changes. */
  addressChanged(): void {
    if (!this.#held) this.#show();
  }

  /** Call when the editor closes. */
  end(): void {
    if (!this.#held) return;
    this.#held = false;
    this.#show();
  }
}
