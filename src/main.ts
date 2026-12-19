import './style.css';
import eventsText from '../data/events.json?raw';
import holidaysText from '../data/holidays.json?raw';
import placesText from '../data/places.geojson?raw';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { CATEGORIES } from './categories.ts';
import { previewDayFrom, type CampusEvent } from './events.ts';
import { formatHolidayNotice, type Holiday } from './holidays.ts';
import { fallbackPlaceNames, supportsWebGL2 } from './map-fallback.ts';
import { dateInIst, formatWeeklyHours, getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { resolvePlaceId } from './place-ids.ts';
import { formatPlaceHash, parsePlaceId } from './place-link.ts';
import { setUpPlaceSearch } from './place-search.ts';
import { rankPlaces, type Place, type PlaceCollection } from './places.ts';
import { buildReportIssueUrl } from './report-issue.ts';
import { openSavedPlaces, setUpSavedPlaces, type SavedPlacesUi } from './saved-places.ts';
import { createShareControl } from './share-place.ts';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let isDark =
  document.documentElement.dataset.theme === 'dark' ||
  (!document.documentElement.dataset.theme && darkQuery.matches);

const themeToggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!;
let onThemeChange: (() => void) | undefined;

function hasSavedTheme(): boolean {
  try {
    const saved = localStorage.getItem('theme');
    return saved === 'dark' || saved === 'light';
  } catch {
    return false;
  }
}

function syncThemeUi(dark: boolean, persist = false): void {
  isDark = dark;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  themeToggle.textContent = dark ? '\u{2600}\u{FE0F} Light' : '\u{1F319} Dark';
  if (persist) {
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {}
  }
}

syncThemeUi(isDark);
themeToggle.addEventListener('click', () => {
  syncThemeUi(!isDark, true);
  onThemeChange?.();
});
darkQuery.addEventListener('change', (event) => {
  if (hasSavedTheme()) return;
  syncThemeUi(event.matches);
  onThemeChange?.();
});

const stressModules = import.meta.glob('../data/stress-places.geojson', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const useStress = new URLSearchParams(window.location.search).has('stress');
const stressText = stressModules['../data/stress-places.geojson'];
const rawPlacesText = useStress && stressText ? stressText : placesText;

const places = JSON.parse(rawPlacesText) as PlaceCollection;
const activePlaceIds = new Set(places.features.map((place) => place.properties.id));
const rankedPlaces = rankPlaces(places);
const events = JSON.parse(eventsText) as CampusEvent[];
const holidays = JSON.parse(holidaysText) as Holiday[];
// ?date=2026-12-20 previews that day's events instead of today's.
const previewDay = previewDayFrom(location.search);

function findPlace(id: string | undefined): Place | undefined {
  const currentId = id ? resolvePlaceId(id, activePlaceIds, retiredPlaceIds) : undefined;
  return currentId ? places.features.find((p) => p.properties.id === currentId) : undefined;
}

const initialId = parsePlaceId(window.location.hash);
const initialPlace = findPlace(initialId);

const mapRoot = new URL(import.meta.env.VITE_MAP_BASE || import.meta.env.BASE_URL + 'map/', location.href);

const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const mapLoading = document.querySelector<HTMLDivElement>('#map-loading')!;
const loadError = document.querySelector<HTMLDivElement>('#map-load-error')!;
const retryLoadButton = document.querySelector<HTMLButtonElement>('#retry-map-load')!;
const mapTools = document.querySelector<HTMLElement>('.map-tools')!;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;
const moreButton = document.querySelector<HTMLButtonElement>('#more-button')!;
const titlePanel = document.querySelector<HTMLElement>('#title-panel')!;
const compact = window.matchMedia('(max-width: 640px), (max-width: 1024px) and (max-height: 500px)');
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const noWebgl = document.querySelector<HTMLElement>('#no-webgl')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const placeDetails = document.querySelector<HTMLDivElement>('#no-webgl-place-details')!;
const openNowButton = document.querySelector<HTMLButtonElement>('#open-now-toggle')!;
const openNowNote = document.querySelector<HTMLParagraphElement>('#open-now-note')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;
const holidayNotice = document.querySelector<HTMLElement>('#holiday-notice')!;
const noWebglHolidayNotice = document.querySelector<HTMLElement>('#no-webgl-holiday-notice')!;
const placeNotice = document.querySelector<HTMLElement>('#place-notice')!;
const printButton = document.querySelector<HTMLButtonElement>('#print-button')!;
const pinButton = document.querySelector<HTMLButtonElement>('#drop-pin-button')!;
const searchInput = document.querySelector<HTMLInputElement>('#place-search')!;
const searchClear = document.querySelector<HTMLButtonElement>('#place-search-clear')!;
const searchResults = document.querySelector<HTMLUListElement>('#place-search-results')!;
const searchStatus = document.querySelector<HTMLParagraphElement>('#place-search-status')!;
const savedContainer = document.querySelector<HTMLDivElement>('#saved-places')!;
let fallbackHoursTimer: number | undefined;

const savedPlaces = openSavedPlaces((id) => resolvePlaceId(id, activePlaceIds, retiredPlaceIds));
// Stays undefined when localStorage is blocked: then there are no stars or chips.
let savedPlacesUi: SavedPlacesUi | undefined;

/** Where focus goes when the last chip is removed. On phones, the search box would open the keyboard. */
function focusWhenNoChips(): HTMLElement {
  return moreButton.hidden ? searchInput : moreButton;
}

function showActions(open: boolean): void {
  titlePanel.hidden = compact.matches && !open;
  moreButton.setAttribute('aria-expanded', String(!titlePanel.hidden));
}

function syncTitleCard(): void {
  if (!compact.matches && document.activeElement === moreButton) searchInput.focus();
  mapTools.classList.toggle('compact', compact.matches);
  moreButton.hidden = !compact.matches;
  searchInput.placeholder = compact.matches ? 'Search places' : 'Name or nickname';
  showActions(titlePanel.contains(document.activeElement));
}

syncTitleCard();
compact.addEventListener('change', syncTitleCard);
moreButton.addEventListener('click', () => showActions(titlePanel.hidden === true));
searchInput.addEventListener('focus', () => showActions(false));
titleCard.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && compact.matches && !titlePanel.hidden) {
    showActions(false);
    moreButton.focus();
  }
});

const DISMISSED_HOLIDAY_KEY = 'naksha:dismissed-holiday-date';

function readDismissedHolidayDate(): string | null {
  try {
    return sessionStorage.getItem(DISMISSED_HOLIDAY_KEY);
  } catch {
    return null;
  }
}

function writeDismissedHolidayDate(date: string): void {
  try {
    sessionStorage.setItem(DISMISSED_HOLIDAY_KEY, date);
  } catch {}
}

let dismissedHolidayDate: string | null = readDismissedHolidayDate();
let renderedHolidayKey: string | null = null;

function syncHolidayNotice(): void {
  const activeDate = previewDay ?? dateInIst(new Date());
  const isDismissed = dismissedHolidayDate === activeDate;
  const message = isDismissed ? null : formatHolidayNotice(activeDate, holidays);
  const nextKey = `${activeDate}:${isDismissed ? 'dismissed' : (message ?? 'none')}`;
  if (nextKey === renderedHolidayKey) return;
  renderedHolidayKey = nextKey;

  if (!message) {
    holidayNotice.hidden = true;
    noWebglHolidayNotice.hidden = true;
    positionBelowTitleCard();
    return;
  }

  holidayNotice.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss holiday notice');
  dismiss.textContent = '\u{00D7}';
  dismiss.addEventListener('click', () => {
    dismissedHolidayDate = activeDate;
    writeDismissedHolidayDate(activeDate);
    syncHolidayNotice();
  });
  holidayNotice.append(text, dismiss);
  holidayNotice.hidden = false;

  noWebglHolidayNotice.textContent = message;
  noWebglHolidayNotice.hidden = false;
  positionBelowTitleCard();
}

function showPlaceNotFound(id: string): void {
  showNotice(`Place not found: "${id}"`);
}

function showNotice(message: string): void {
  placeNotice.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss notice');
  dismiss.textContent = '\u{00D7}';
  dismiss.addEventListener('click', hidePlaceNotFound);
  placeNotice.append(text, dismiss);
  placeNotice.hidden = false;
  positionBelowTitleCard();
}

function hidePlaceNotFound(): void {
  if (placeNotice.hidden) return;
  placeNotice.hidden = true;
  positionBelowTitleCard();
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function positionBelowTitleCard(): void {
  const top = `${mapTools.getBoundingClientRect().bottom + 8}px`;
  document.body.style.setProperty('--below-tools', top);
}

const titleObserver = new ResizeObserver(positionBelowTitleCard);
titleObserver.observe(mapTools);
window.addEventListener('resize', positionBelowTitleCard);
positionBelowTitleCard();
syncHolidayNotice();
window.setInterval(syncHolidayNotice, 60_000);

const placeButtons = new Map<string, HTMLButtonElement>();
let lastHandledHash = window.location.hash;

function rememberPlace(place: Place): void {
  const nextHash = formatPlaceHash(place.properties.id);
  if (window.location.hash !== nextHash) {
    history.pushState(null, '', nextHash);
    lastHandledHash = window.location.hash;
  }
}

function openFallbackPlace(place: Place, updateHistory = true): void {
  hidePlaceNotFound();
  if (updateHistory) rememberPlace(place);
  savedPlacesUi?.opened(place);
  placeButtons.get(place.properties.id)!.after(placeDetails);
  showPlaceDetails(place);
}

function clearFallbackPlace(): void {
  window.clearInterval(fallbackHoursTimer);
  placeDetails.hidden = true;
}

function showTextView(): void {
  listButton.hidden = true;
  printButton.hidden = true;
  openNowButton.hidden = true;
  openNowNote.hidden = true;
  noWebgl.hidden = false;
  noWebgl.scrollTop = 0;
  positionBelowTitleCard();
  if (placeButtons.size) return;

  fallbackPlaceNames(places).forEach((name, index) => {
    const place = places.features[index]!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    placeButtons.set(place.properties.id, button);
    button.addEventListener('click', () => openFallbackPlace(place));
    const item = document.createElement('li');
    item.append(button);
    placesList.append(item);
  });
}

function syncFallbackFromLocation(): void {
  const id = parsePlaceId(window.location.hash);
  const place = findPlace(id);
  if (place) {
    openFallbackPlace(place, false);
  } else {
    clearFallbackPlace();
    if (id === undefined) hidePlaceNotFound();
    else showPlaceNotFound(id);
  }
}

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  mapLoading.hidden = true;
  showTextView();
  setUpPlaceSearch(searchInput, searchClear, searchResults, searchStatus, places.features, (place) =>
    openFallbackPlace(place),
  );
  savedPlacesUi = setUpSavedPlaces(
    savedPlaces,
    savedContainer,
    places.features,
    (place) => openFallbackPlace(place),
    focusWhenNoChips,
  );
  syncFallbackFromLocation();

  const onLocationChange = (): void => {
    if (window.location.hash === lastHandledHash) return;
    lastHandledHash = window.location.hash;
    syncFallbackFromLocation();
  };
  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);
} else {
  const loadMap = async (): Promise<void> => {
    loadError.hidden = true;
    mapLoading.hidden = false;
    mapElement.setAttribute('aria-busy', 'true');
    retryLoadButton.disabled = true;
    try {
      const { startMapApp } = await import('./map-app.ts');
      startMapApp({
        places,
        rankedPlaces,
        events,
        holidays,
        previewDay,
        mapRoot,
        initialId,
        initialPlace,
        findPlace,
        mapElement,
        mapTools,
        titleCard,
        moreButton,
        titlePanel,
        compact,
        status,
        noWebgl,
        openNowButton,
        openNowNote,
        listButton,
        listDialog,
        placeNotice,
        printButton,
        pinButton,
        searchInput,
        searchClear,
        searchResults,
        searchStatus,
        savedPlaces,
        savedContainer,
        getSavedPlacesUi: () => savedPlacesUi,
        setSavedPlacesUi: (ui) => {
          savedPlacesUi = ui;
        },
        getLastHandledHash: () => lastHandledHash,
        setLastHandledHash: (hash) => {
          lastHandledHash = hash;
        },
        focusWhenNoChips,
        showActions,
        showNotice,
        showPlaceNotFound,
        hidePlaceNotFound,
        rememberPlace,
        openFallbackPlace,
        clearFallbackPlace,
        showTextView,
        syncFallbackFromLocation,
        prefersReducedMotion,
        positionBelowTitleCard,
        appendHours,
        createReportLink,
        createPlaceActions,
        getIsDark: () => isDark,
        setOnThemeChange: (cb) => {
          onThemeChange = cb;
        },
        onReady: () => {
          mapLoading.hidden = true;
          mapElement.removeAttribute('aria-busy');
        },
      });
    } catch {
      mapLoading.hidden = true;
      mapElement.removeAttribute('aria-busy');
      retryLoadButton.disabled = false;
      positionBelowTitleCard();
      loadError.hidden = false;
    }
  };

  retryLoadButton.addEventListener('click', () => void loadMap());
  void loadMap();
}

/** The star and "Share" buttons. */
function createPlaceActions(place: Place): HTMLElement {
  const actions = createShareControl(place);
  const star = savedPlacesUi?.createStarButton(place);
  if (star) actions.prepend(star);
  return actions;
}

function appendHours(root: HTMLElement, raw?: string): number | undefined {
  const schedule = raw && parseOpeningHours(raw);
  if (!schedule) return;

  const hours = document.createElement('p');
  hours.className = 'place-hours';
  root.append(hours);

  const details = document.createElement('details');
  details.className = 'weekly-hours';
  const summary = document.createElement('summary');
  summary.textContent = 'Weekly hours';
  if (root === placeDetails) {
    details.addEventListener('toggle', () => {
      if (details.open) {
        const target = root.offsetHeight <= noWebgl.clientHeight ? root : details;
        target.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Next seven days in Indian Standard Time');
  details.append(summary, table);

  let displayedDate = '';
  const updateStatus = () => {
    const now = new Date();
    const status = getOpeningStatus(schedule, now, holidays);
    if (hours.textContent !== status.text) hours.textContent = status.text;
    hours.dataset.state = status.isOpen ? 'open' : 'closed';

    const today = dateInIst(now);
    if (today === displayedDate) return;
    displayedDate = today;
    const week = formatWeeklyHours(schedule, now, holidays);
    if (!week.length) {
      details.remove();
      return;
    }

    // Keep the disclosure open and focused when the dates roll over at midnight.
    if (!details.parentElement) hours.after(details);
    table.replaceChildren();
    for (const { day, hours } of week) {
      const row = table.insertRow();
      if (row.rowIndex === 0) row.setAttribute('aria-current', 'date');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = day;
      row.append(label);
      row.insertCell().textContent = hours;
    }
  };
  updateStatus();
  return window.setInterval(updateStatus, 15_000);
}

function createReportLink(place: Place): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = 'place-report';
  link.href = buildReportIssueUrl(place);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Something wrong here? (GitHub \u{2197})';
  return link;
}

function showPlaceDetails(place: Place): void {
  const { label } = CATEGORIES[place.properties.category];
  placeDetails.replaceChildren();
  window.clearInterval(fallbackHoursTimer);
  const title = document.createElement('h2');
  title.tabIndex = -1;
  title.textContent = place.properties.name;
  const category = document.createElement('p');
  category.textContent = label;
  placeDetails.append(title, category);

  const url = osmUrl(place.properties.osm);
  if (url !== undefined) {
    const link = document.createElement('a');
    link.className = 'place-osm';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'View on OpenStreetMap';
    placeDetails.append(link);
  }
  placeDetails.append(createPlaceActions(place));
  fallbackHoursTimer = appendHours(placeDetails, place.properties.opening_hours);
  placeDetails.append(createReportLink(place));

  placeDetails.hidden = false;
  title.focus({ preventScroll: true });
  placeDetails.scrollIntoView({ block: placeDetails.offsetHeight > noWebgl.clientHeight ? 'start' : 'nearest' });
}