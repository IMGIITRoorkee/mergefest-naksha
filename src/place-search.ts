import { findRooms, roomQuery, type RoomMatch } from './rooms.ts';
import type { Place } from './places.ts';
import type { PlaceStatus } from './place-status.ts';
import { parseMapSearch, unlistedResults, type MapResult } from './map-search.ts';
import { formatEventTime, istMidnight, type CampusEvent } from './events.ts';
import { resolveViewTime, type ViewTime } from './preview-time.ts';
import { findByMapName, findBuildings, findEvents, findPlaces, normalizePlaceQuery } from './search.ts';
import { buildingRows, type MappedBuilding } from './buildings.ts';
import { formatDigipin, parseDigipin } from './digipin.ts';
import { canShowAll } from './search-results.ts';
import { put, text } from './text.ts';

const EVENT_ROW = 'event-result-';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface BuildingSearch {
  load: () => Promise<MappedBuilding[]>;
  choose: (building: MappedBuilding) => void;
}

/** One row in the results: a place, an event, a mapped feature, a spot typed as a DIGIPIN, or "Show all". */
type Choice = { id: string; label: string; detail: string; choose: () => void; showAll?: boolean; group?: string; end?: number; status?: () => PlaceStatus | undefined };

/** For the map: show every match at once, and hear when that should stop. */
export interface ShowAllOnMap {
  /** False while the map can't show them, e.g. when only the list of places is on screen. */
  available(): boolean;
  show(places: Place[], query: string): void;
  /** A new search, a chosen place or Clear: the map goes back to normal. */
  reset(): void;
}

export function setUpPlaceSearch(
  input: HTMLInputElement,
  clearButton: HTMLButtonElement,
  list: HTMLUListElement,
  status: HTMLParagraphElement,
  places: readonly Place[],
  onChoose: (place: Place) => void,
  onChooseDigipin?: (code: string) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  showAllOnMap?: ShowAllOnMap,
  isPlaceVisible?: (place: Place) => boolean,
  buildings?: BuildingSearch,
  rooms?: { load: () => Promise<RoomMatch[]>; choose: (room: RoomMatch) => void },
  mapSearch?: { load: () => Promise<unknown>; choose: (row: MapResult) => void },
  events?: { all: readonly CampusEvent[]; choose: (event: CampusEvent) => void; getViewTime?: () => ViewTime },
  getStatus?: (place: Place) => PlaceStatus | undefined,
): { refresh: () => void } {
  let matches: Choice[] = [];
  let index: MappedBuilding[] | undefined;
  let loading = false;
  let mapIndex: MapResult[] | undefined;
  let loadingMap = false;
  let roomIndex: RoomMatch[] | undefined;
  let loadingRooms = false;
  let roomLoadFailed = false;
  let options: HTMLElement[] = [];
  let activeIndex = -1;
  let eventTimer: ReturnType<typeof setTimeout> | undefined;
  let statusTimer: ReturnType<typeof setInterval> | undefined;

  function syncClearButton(): void {
    clearButton.hidden = input.value.length === 0;
  }

  // An active search with no matches still has a status message.
  function searchIsActive(): boolean {
    return !list.hidden || !!status.textContent;
  }

  function closeResults(): void {
    clearTimeout(eventTimer);
    clearInterval(statusTimer);
    matches = [];
    options = [];
    activeIndex = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    status.textContent = '';
  }

  function clear(): void {
    input.value = '';
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    input.focus();
  }

  function choose(match: Choice): void {
    if (match.showAll) return match.choose();
    input.value = match.label;
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    match.choose();
  }

  function chooseAll(found: Place[]): void {
    const query = input.value;
    closeResults();
    showAllOnMap!.show(found, query);
  }

  /** Whether the results on screen follow the live clock. */
  let shownLive = false;

  function eventViewTime(): ViewTime {
    return events?.getViewTime?.() ?? resolveViewTime(null, null, Date.now());
  }

  function eventChoices(allowTypos: boolean, keep?: string): Choice[] {
    if (!events) return [];
    const view = eventViewTime();
    const at = view.now ?? istMidnight(view.day);
    // A highlighted event stays when it ends on the live clock, but not when the time shown changes.
    const keepId = shownLive && view.isLive ? keep?.replace(EVENT_ROW, '') : undefined;
    return findEvents(events.all, input.value, at, { allowTypos, keepId })
      .map((event) => {
        const venue = places.find((place) => place.properties.id === event.place);
        return {
          id: EVENT_ROW + event.id,
          label: event.title,
          detail: [formatEventTime(event, true, text()), ...(venue ? [getPlaceName(venue)] : [])].join(' · '),
          group: text().events,
          end: Date.parse(event.end),
          choose: () => events.choose(event),
        };
      });
  }

  /** Redraws when the next event in the results ends. */
  function watchEventEnds(): void {
    const view = eventViewTime();
    shownLive = view.isLive;
    if (!view.isLive) return;
    const now = view.now ?? Date.now();
    const ends = matches.flatMap(({ end }) => (end && end > now ? [end - now] : []));
    // A timer can't wait for more than 24 days, so look again after one.
    if (ends.length) eventTimer = setTimeout(refreshMatches, Math.min(...ends, DAY_MS));
  }

  /** Redraws when a place in the results opens or closes. */
  function watchStatuses(): void {
    // Even a row with nothing to say now can still close later.
    if (!getStatus) return;
    const read = () => String(matches.map((match) => match.status?.()?.text));
    const shown = read();
    statusTimer = setInterval(() => {
      if (read() !== shown) refreshMatches();
    }, 15_000);
  }

  function choices(keep?: string): Choice[] {
    const code = onChooseDigipin ? parseDigipin(input.value) : undefined;
    const digipin: Choice[] = code
      ? [{ id: 'place-result-digipin', label: formatDigipin(code), detail: 'DIGIPIN', choose: () => onChooseDigipin!(code) }]
      : [];
    const pool = isPlaceVisible ? places.filter(isPlaceVisible) : places;
    const found = findPlaces(pool, input.value);
    const features = findByMapName(mapIndex ?? [], input.value);
    const mapped = findBuildings(index ?? [], places, input.value);
    const showAll: Choice[] = showAllOnMap?.available() && canShowAll(found)
      ? [{ id: 'place-result-show-all', label: text().showAll(found.length), detail: '', choose: () => chooseAll(found), showAll: true }]
      : [];
    return [
      ...showAll,
      ...digipin,
      ...found.map((place) => ({
        id: `place-result-${place.properties.id}`,
        label: getPlaceName(place),
        detail: text().category(place.properties.category),
        choose: () => onChoose(place),
        status: getStatus && (() => getStatus(place)),
      })),
      ...findRooms(roomIndex ?? [], input.value).map(room => ({
        id: `room-result-${room.building}-${room.id}`,
        label: room.label,
        detail: `${room.name} · ${room.floorLabel}`,
        choose: () => rooms!.choose(room),
      })),
      // An event a typo away is only a guess, so leave it out when a place matches.
      ...eventChoices(found.length === 0, keep),
      ...buildingRows(mapped, text()).map(({ building, detail }) => ({
        id: `building-result-${building.osm.replace('/', '-')}`,
        label: building.name,
        detail,
        group: text().otherBuildings,
        choose: () => buildings!.choose(building),
      })),
      ...features.map(row => {
        const peers = features.filter(other => other.kind === row.kind && other.name === row.name);
        const kind = text().kind(row.kind);
        return {
          id: `map-result-${row.osm.replace('/', '-')}`,
          label: row.name,
          detail: peers.length === 1 ? kind : text().numbered(kind, peers.indexOf(row) + 1, peers.length),
          group: text().mapFeatures,
          choose: () => mapSearch!.choose(row),
        };
      }),
    ];
  }

  // Optional indexes can arrive after a user has highlighted a result.
  function refreshMatches(): void {
    if (list.hidden && !status.textContent) return;
    const active = matches[activeIndex]?.id;
    const scroll = list.scrollTop;
    showResults(false, active);
    const next = matches.findIndex(match => match.id === active);
    if (next >= 0) activate(next);
    list.scrollTop = scroll;
  }

  async function loadBuildingIndex(): Promise<void> {
    if (!buildings || index || loading) return;
    loading = true;
    try {
      index = await buildings.load();
    } catch {
      // Retry on the next focus or search.
    }
    loading = false;
    // A failure adds no rows, so leave any results on screen alone.
    if (index || matches.length === 0) refreshMatches();
  }

  function showResults(loadIndexes = false, keep?: string): void {
    if (loadIndexes && normalizePlaceQuery(input.value)) void loadBuildingIndex();
    if (loadIndexes && mapSearch && !mapIndex && !loadingMap && normalizePlaceQuery(input.value)) {
      loadingMap = true;
      void mapSearch.load().then(data => {
        mapIndex = unlistedResults(parseMapSearch(data), places);
      }).catch(() => {
        // Older cached maps may have no index. Retry on the next query.
      }).finally(() => {
        loadingMap = false;
        refreshMatches();
      });
    }
    if (loadIndexes && rooms && !roomIndex && !loadingRooms && roomQuery(input.value)) {
      loadingRooms = true;
      roomLoadFailed = false;
      void rooms.load().then(index => {
        roomIndex = index;
      }).catch(() => {
        // A failed request says nothing about which rooms exist. Retry on the next search.
        roomLoadFailed = true;
      }).finally(() => {
        loadingRooms = false;
        if (roomQuery(input.value)) refreshMatches();
      });
    }
    syncClearButton();
    closeResults();
    matches = choices(keep);
    watchEventEnds();
    if (matches.length === 0) {
      if (normalizePlaceQuery(input.value)) {
        const words = text();
        put(status, loadingRooms && roomQuery(input.value) ? words.searchingRooms
          : roomLoadFailed && roomQuery(input.value) ? words.roomsUnavailable
          : loadingMap ? words.searchingMap
          : loading ? words.searchingBuildings
          : words.noMatches);
      }
      return;
    }

    const count = matches.filter((match) => !match.showAll).length;
    put(status, text().matches(count));
    let group: HTMLElement | undefined;
    let currentGroup: string | undefined;
    for (const match of matches) {
      if (match.group && match.group !== currentGroup) {
        currentGroup = match.group;
        group = document.createElement('li');
        group.setAttribute('role', 'group');
        const heading = document.createElement('div');
        put(heading, match.group);
        group.lang = heading.lang;
        heading.setAttribute('aria-hidden', 'true');
        group.setAttribute('aria-label', heading.textContent);
        group.append(heading);
        list.append(group);
      }
      const option = document.createElement(match.group ? 'div' : 'li');
      option.id = match.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      put(option, match.label);
      if (match.showAll) {
        option.className = 'place-result-show-all';
      } else {
        const detail = document.createElement('span');
        put(detail, match.detail);
        const current = match.status?.();
        if (current) {
          const open = document.createElement('em');
          open.dataset.state = current.state;
          put(open, current.text);
          detail.append(' · ', open);
        }
        option.append(detail);
      }
      option.addEventListener('click', () => choose(match));
      options.push(option);
      (group ?? list).append(option);
    }
    watchStatuses();
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  }

  syncClearButton();

  input.addEventListener('focus', () => void loadBuildingIndex());

  function activate(index: number): void {
    options[activeIndex]?.setAttribute('aria-selected', 'false');
    activeIndex = index;
    const option = options[index]!;
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  // Keep focus on the combobox while a pointer interacts with results or the clear button.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('click', clear);
  input.addEventListener('input', () => {
    showAllOnMap?.reset();
    showResults(true);
  });
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if (event.key === 'Escape' && searchIsActive()) {
      event.preventDefault();
      closeResults();
      return;
    }
    if (event.key === 'Enter' && !list.hidden) {
      // Enter without picking a row still opens the first place, as it did
      // before "Show all" was added above it.
      const match = activeIndex >= 0 ? matches[activeIndex] : matches.find((choice) => !choice.showAll);
      if (match) {
        event.preventDefault();
        choose(match);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) showResults(true);
    if (matches.length === 0) return;

    event.preventDefault();
    if (event.key === 'ArrowDown') {
      activate((activeIndex + 1) % matches.length);
    } else {
      activate((Math.max(activeIndex, 0) + matches.length - 1) % matches.length);
    }
  });

  input.dataset.searchReady = 'true';
  return { refresh: refreshMatches };
}
