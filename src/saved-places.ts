import type { Place } from './places.ts';

export const RECENT_LIMIT = 5;
const SAVED_PLACES = 'naksha.saved-places.v1';
const NAMED_LISTS = 'naksha.named-lists.v1';

type SavedStorage = Pick<Storage, 'getItem' | 'setItem'>;

function savedJson(key: string, storage: () => SavedStorage) {
  return {
    read: () => JSON.parse(storage().getItem(key) ?? 'null'),
    write: (value: unknown) => storage().setItem(key, JSON.stringify(value)),
  };
}

function currentIds(value: unknown, resolve: (id: string) => string | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.map((id) => (typeof id === 'string' ? resolve(id) : undefined));
  // Two old ids can lead to the same place.
  return [...new Set(ids.filter((id) => id !== undefined))];
}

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
  const stored = savedJson(SAVED_PLACES, storage);

  // Read every time rather than keeping a copy, so that two open tabs don't undo each other's changes.
  function read(): SavedIds {
    try {
      const data = stored.read();
      return { starred: currentIds(data?.starred, resolve), recent: currentIds(data?.recent, resolve).slice(0, RECENT_LIMIT) };
    } catch {
      return { starred: [], recent: [] };
    }
  }

  function write(ids: SavedIds): void {
    try {
      stored.write(ids);
    } catch {
      // Storage can fill up later. What was saved before is still there.
    }
  }

  try {
    // Reading can work where writing doesn't, so try both. This also stores the current ids.
    stored.write(read());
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

export interface NamedPlaceList {
  readonly id: string;
  readonly name: string;
  readonly placeIds: readonly string[];
}

type NameResult = { list: NamedPlaceList } | { error: string };

export interface NamedPlaceLists {
  all(): readonly NamedPlaceList[];
  create(name: string): NameResult;
  rename(id: string, name: string): NameResult;
  remove(id: string): void;
  setMembership(id: string, placeId: string, included: boolean): void;
  /** The list already saved with this name, or this name and a number, and the same places. */
  findCopy(name: string, placeIds: readonly string[]): NamedPlaceList | undefined;
  /** Saves a shared list. A taken name gets a number, so no other list is changed. */
  saveCopy(name: string, placeIds: readonly string[]): NamedPlaceList;
}

export function openNamedPlaceLists(
  resolve: (id: string) => string | undefined,
  storage: () => SavedStorage = () => localStorage,
): NamedPlaceLists {
  const stored = savedJson(NAMED_LISTS, storage);
  let memory: NamedPlaceList[] = [];
  let sessionOnly = false;

  function read(): NamedPlaceList[] {
    if (sessionOnly) return memory;
    try {
      const data = stored.read();
      memory = Array.isArray(data) ? data.flatMap((entry) => {
        if (typeof entry?.id !== 'string' || typeof entry.name !== 'string' || !entry.name.trim()) return [];
        return [{ id: entry.id, name: entry.name.trim(), placeIds: currentIds(entry.placeIds, resolve) }];
      }) : [];
    } catch {
      // Use the last snapshot if reading becomes unavailable.
    }
    return memory;
  }

  function write(lists: NamedPlaceList[]): void {
    memory = lists;
    if (sessionOnly) return;
    try {
      stored.write(lists);
    } catch {
      // Keep subsequent edits together even if reads still work after a failed write.
      sessionOnly = true;
    }
  }

  function saveName(name: string, id?: string): NameResult {
    const trimmed = name.trim();
    if (!trimmed) return { error: 'Enter a list name.' };
    const lists = read();
    if (lists.some((list) => list.id !== id && list.name.toLowerCase() === trimmed.toLowerCase())) {
      return { error: 'A list with this name already exists.' };
    }
    if (id !== undefined) {
      const existing = lists.find((list) => list.id === id);
      if (!existing) return { error: 'This list no longer exists.' };
      const list = { ...existing, name: trimmed };
      write(lists.map((other) => (other.id === id ? list : other)));
      return { list };
    }
    return { list: addList(trimmed, []) };
  }

  /** Goes through "Name", "Name (2)", "Name (3)"… to a list with these places or a free name. */
  function findSlot(name: string, placeIds: readonly string[]): { name: string; saved?: NamedPlaceList } {
    const wanted = new Set(placeIds);
    const byName = new Map(read().map((list) => [list.name.toLowerCase(), list]));
    for (let number = 1; ; number += 1) {
      const candidate = number === 1 ? name.trim() : `${name.trim()} (${number})`;
      const saved = byName.get(candidate.toLowerCase());
      if (!saved) return { name: candidate };
      if (saved.placeIds.length === wanted.size && saved.placeIds.every((id) => wanted.has(id))) {
        return { name: saved.name, saved };
      }
    }
  }

  function addList(name: string, placeIds: readonly string[]): NamedPlaceList {
    const list = { id: crypto.getRandomValues(new Uint32Array(4)).join('-'), name, placeIds };
    write([...read(), list]);
    return list;
  }

  return {
    all: read,
    create: saveName,
    findCopy: (name, placeIds) => findSlot(name, placeIds).saved,
    saveCopy(name, placeIds) {
      const slot = findSlot(name, placeIds);
      return slot.saved ?? addList(slot.name, placeIds);
    },
    rename: (id, name) => saveName(name, id),
    remove(id) {
      write(read().filter((list) => list.id !== id));
    },
    setMembership(id, placeId, included) {
      const current = resolve(placeId);
      if (!current) return;
      write(read().map((list) => {
        if (list.id !== id || list.placeIds.includes(current) === included) return list;
        const placeIds = included ? [...list.placeIds, current] : list.placeIds.filter((other) => other !== current);
        return { ...list, placeIds };
      }));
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
  onInteract: () => void = () => {},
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
    open.addEventListener('click', () => { onInteract(); onChoose(place, open); });

    const unstar = document.createElement('button');
    unstar.type = 'button';
    unstar.className = 'saved-place-unstar';
    unstar.textContent = '★';
    unstar.setAttribute('aria-label', `Remove ${shown} from starred`);
    unstar.addEventListener('click', () => {
      onInteract();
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
        onInteract();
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
