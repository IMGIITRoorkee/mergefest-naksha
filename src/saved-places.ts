import type { Place } from './places.ts';

export const RECENT_LIMIT = 5;
const SAVED_PLACES = 'naksha.saved-places.v1';

type SavedStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface SavedIds {
  /** In the order they were starred, so existing chips never move. */
  starred: string[];
  /** Newest first. */
  recent: string[];
}

export interface SavedPlaces {
  /** What to show as chips. A starred place isn't repeated among the recent ones. */
  list(): SavedIds;
  isStarred(id: string): boolean;
  toggleStar(id: string): void;
  opened(id: string): void;
  clearRecent(): void;
}

/**
 * Starred and recently opened place ids, kept only in this browser.
 * `resolve` gives a place's current id, or undefined if it's gone.
 * Returns undefined when storage is blocked or full.
 */
export function openSavedPlaces(
  resolve: (id: string) => string | undefined,
  storage: () => SavedStorage = () => localStorage,
): SavedPlaces | undefined {
  function currentIds(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const ids = value.map((id) => (typeof id === 'string' ? resolve(id) : undefined));
    // Two old ids can lead to the same place.
    return [...new Set(ids.filter((id) => id !== undefined))];
  }

  // Read every time rather than keeping a copy, so that two open tabs don't undo each other's changes.
  function read(): SavedIds {
    try {
      const data = JSON.parse(storage().getItem(SAVED_PLACES) ?? '{}');
      return { starred: currentIds(data?.starred), recent: currentIds(data?.recent).slice(0, RECENT_LIMIT) };
    } catch {
      return { starred: [], recent: [] };
    }
  }

  function write(ids: SavedIds): void {
    try {
      storage().setItem(SAVED_PLACES, JSON.stringify(ids));
    } catch {
      // Storage can fill up later. What was saved before is still there.
    }
  }

  try {
    // Reading can work where writing doesn't, so try both. This also stores the current ids.
    storage().setItem(SAVED_PLACES, JSON.stringify(read()));
  } catch {
    return undefined;
  }

  return {
    list() {
      const { starred, recent } = read();
      return { starred, recent: recent.filter((id) => !starred.includes(id)) };
    },
    isStarred: (id) => read().starred.includes(id),
    toggleStar(id) {
      const { starred, recent } = read();
      write({ starred: starred.includes(id) ? starred.filter((other) => other !== id) : [...starred, id], recent });
    },
    opened(id) {
      const { starred, recent } = read();
      write({ starred, recent: [id, ...recent.filter((other) => other !== id)].slice(0, RECENT_LIMIT) });
    },
    clearRecent() {
      write({ starred: read().starred, recent: [] });
    },
  };
}

interface Chip {
  item: HTMLLIElement;
  open: HTMLButtonElement;
  unstar: HTMLButtonElement;
}

export interface SavedPlacesUi {
  /** Call when a place's details open. */
  opened(place: Place): void;
  /** A star button for the open place. Only the last one made is kept up to date. */
  createStarButton(place: Place): HTMLButtonElement;
  /** Refreshes chip labels when the display language changes. */
  refreshLabels(): void;
}

/** Shows the saved places as a row of chips. `focusWhenEmpty` gets focus when the last chip goes. */
export function setUpSavedPlaces(
  saved: SavedPlaces | undefined,
  container: HTMLElement,
  places: readonly Place[],
  onChoose: (place: Place, chip: HTMLButtonElement) => void,
  focusWhenEmpty: () => HTMLElement,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): SavedPlacesUi | undefined {
  if (!saved) return undefined;

  const placesById = new Map(places.map((place) => [place.properties.id, place]));
  // Chips are reused, so that closing a popup can give focus back to the chip that opened it.
  const chips = new Map<string, Chip>();
  let syncStarButton: (() => void) | undefined;

  function createList(label: string): HTMLUListElement {
    const list = document.createElement('ul');
    // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', label);
    return list;
  }

  const starredList = createList('Starred places');
  const recentList = createList('Recent places');
  const scroller = document.createElement('div');
  scroller.className = 'saved-places-scroll';
  scroller.append(starredList, recentList);

  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'saved-places-clear';
  clear.textContent = 'Clear';
  clear.setAttribute('aria-label', 'Clear recent places');
  clear.addEventListener('click', () => {
    saved.clearRecent();
    render();
    focusChip(0);
  });
  container.append(scroller, clear);

  function focusChip(index: number): void {
    const buttons = scroller.querySelectorAll<HTMLButtonElement>('.saved-place-open');
    (buttons[Math.min(index, buttons.length - 1)] ?? focusWhenEmpty()).focus();
  }

  function chipFor(id: string): Chip {
    const existing = chips.get(id);
    if (existing) return existing;

    const place = placesById.get(id)!;
    const shown = getPlaceName(place);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'saved-place-open';
    open.textContent = shown;
    open.title = shown;
    open.addEventListener('click', () => onChoose(place, open));

    const unstar = document.createElement('button');
    unstar.type = 'button';
    unstar.className = 'saved-place-unstar';
    unstar.textContent = '★';
    unstar.setAttribute('aria-label', `Remove ${shown} from starred`);
    unstar.addEventListener('click', () => {
      const index = [...starredList.children].indexOf(item);
      saved!.toggleStar(id);
      render();
      // The chip stays, among the recent ones, if the place was opened lately.
      if (item.isConnected) open.focus();
      else focusChip(index);
    });

    const item = document.createElement('li');
    item.append(open, unstar);
    const chip = { item, open, unstar };
    chips.set(id, chip);
    return chip;
  }

  function fill(list: HTMLUListElement, ids: string[], starred: boolean): void {
    list.hidden = ids.length === 0;
    list.replaceChildren(
      ...ids.map((id) => {
        const { item, open, unstar } = chipFor(id);
        const place = placesById.get(id);
        if (place) {
          const shown = getPlaceName(place);
          open.textContent = shown;
          open.title = shown;
          unstar.setAttribute('aria-label', `Remove ${shown} from starred`);
        }
        unstar.hidden = !starred;
        return item;
      }),
    );
  }

  function render(): void {
    const { starred, recent } = saved!.list();
    fill(starredList, starred, true);
    fill(recentList, recent, false);
    clear.hidden = recent.length === 0;
    container.hidden = starred.length + recent.length === 0;
    syncStarButton?.();
  }

  render();
  // Another tab changed them.
  window.addEventListener('storage', render);

  return {
    opened(place) {
      saved.opened(place.properties.id);
      render();
    },
    createStarButton(place) {
      const { id } = place.properties;
      const shown = getPlaceName(place);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'place-share-button';
      syncStarButton = () => {
        const starred = saved.isStarred(id);
        button.textContent = starred ? '★ Starred' : '☆ Star';
        button.setAttribute('aria-label', starred ? `Remove ${shown} from starred` : `Add ${shown} to starred`);
      };
      syncStarButton();
      button.addEventListener('click', () => {
        saved.toggleStar(id);
        render();
      });
      return button;
    },
    refreshLabels() {
      render();
    },
  };
}
