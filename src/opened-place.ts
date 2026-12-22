import type { Place } from './places.ts';

/**
 * The open popup and its directory place, if any. Mapped buildings have no directory entry. They're set and cleared together, so a place
 * is never left behind after its popup has closed.
 */
export class OpenedPlace<Popup> {
  #open: { popup: Popup; place: Place | undefined } | undefined;

  get popup(): Popup | undefined {
    return this.#open?.popup;
  }

  get place(): Place | undefined {
    return this.#open?.place;
  }

  opened(popup: Popup, place: Place | undefined): void {
    this.#open = { popup, place };
  }

  /** Call when a popup closes. Returns false if another popup has opened since. */
  closed(popup: Popup): boolean {
    if (this.#open?.popup !== popup) return false;
    this.#open = undefined;
    return true;
  }
}
