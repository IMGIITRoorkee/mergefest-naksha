import type { Map as MapLibreMap } from 'maplibre-gl';
import { roundDistance } from './nearby.ts';
import type { Closure, RoadClosure } from './closures.ts';
import type { Language } from './i18n.ts';
import type { Place } from './places.ts';
import { setUpPlaceSearch } from './place-search.ts';
import { createWalkRouter, type WalkRouteResult } from './walk-route.ts';
import { buildWalkGraph, type WalkwaysData } from './walk-graph.ts';
import type { LngLat } from './campus.ts';
import { clearWalkRoute, drawWalkRoute } from './walk-layer.ts';

interface WalkField {
  root: HTMLDivElement;
  input: HTMLInputElement;
  clear: HTMLButtonElement;
  list: HTMLUListElement;
  status: HTMLParagraphElement;
}

export interface WalkPlaceMarker {
  moveTo(place: Place): void;
  remove(): void;
}

export interface WalkPanelController {
  open(destination?: Place, returnFocusTo?: HTMLElement): Promise<void>;
  close(restoreFocus?: boolean): void;
  refresh(): void;
  refreshRoute(): void;
  styleLoaded(): void;
}

export interface WalkPanelOptions {
  places: readonly Place[];
  closures: readonly Closure[];
  getLanguage: () => Language;
  getPlaceName: (place: Place) => string;
  getNow: () => number;
  isDark: () => boolean;
  createPlaceMarker?: (place: Place, kind: 'start' | 'destination') => WalkPlaceMarker;
  map?: MapLibreMap;
  fitRoute?: (points: LngLat[], panel: HTMLElement) => void;
  onClose?: () => void;
}

const TEXT = {
  en: {
    heading: 'Walking directions',
    collapse: 'Collapse walking directions',
    expand: 'Expand walking directions',
    close: 'Close directions',
    start: 'Start',
    finish: 'Destination',
    search: 'Search places',
    placeholder: 'Name or nickname',
    clearField: 'Clear place',
    swap: 'Swap places',
    clear: 'Clear route',
    loading: 'Loading walking network…',
    loadFailed: 'Could not load walking directions. Check your connection and try again.',
    retry: 'Retry',
    choose: 'Choose a start and destination to see a walking route.',
    placeNotConnected: 'A mapped walking path could not be reached within 100 m of one of these places.',
    disconnected: 'No connected walking route is mapped between these places.',
    blockedByClosure: 'A current closure blocks the mapped walking route between these places.',
    samePlace: 'Choose two different places.',
    about: 'About',
    metres: 'm',
    minutes: 'min',
    attribution: '© OpenStreetMap contributors',
  },
  hi: {
    heading: 'पैदल रास्ता',
    collapse: 'पैदल रास्ते समेटें',
    expand: 'पैदल रास्ते खोलें',
    close: 'रास्ता बंद करें',
    start: 'शुरुआत',
    finish: 'मंज़िल',
    search: 'जगह खोजें',
    placeholder: 'नाम या उपनाम',
    clearField: 'जगह हटाएँ',
    swap: 'जगहें बदलें',
    clear: 'रास्ता साफ़ करें',
    loading: 'पैदल रास्तों का नक्शा लोड हो रहा है…',
    loadFailed: 'पैदल रास्ते लोड नहीं हुए। इंटरनेट जाँचकर फिर कोशिश करें।',
    retry: 'फिर कोशिश करें',
    choose: 'पैदल रास्ता देखने के लिए शुरुआत और मंज़िल चुनें।',
    placeNotConnected: 'इनमें से किसी जगह से 100 मीटर के भीतर पैदल रास्ता नहीं मिला।',
    disconnected: 'इन जगहों के बीच जुड़ा हुआ पैदल रास्ता दर्ज नहीं है।',
    blockedByClosure: 'अभी की बंदी इन जगहों के बीच का पैदल रास्ता रोकती है।',
    samePlace: 'दो अलग-अलग जगहें चुनें।',
    about: 'लगभग',
    metres: 'मीटर',
    minutes: 'मिनट',
    attribution: '© OpenStreetMap योगदानकर्ता',
  },
} satisfies Record<Language, Record<string, string>>;

function createField(which: 'start' | 'finish'): WalkField {
  const root = document.createElement('div');
  root.className = 'place-search walk-search';
  const label = document.createElement('label');
  const input = document.createElement('input');
  const clear = document.createElement('button');
  const clearIcon = document.createElement('span');
  const list = document.createElement('ul');
  const status = document.createElement('p');
  const id = `walk-${which}-search`;
  label.htmlFor = id;
  input.id = id;
  input.type = 'text';
  input.role = 'combobox';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', `${id}-results`);
  input.setAttribute('aria-expanded', 'false');
  clear.type = 'button';
  clear.className = 'place-search-clear';
  clear.hidden = true;
  clearIcon.setAttribute('aria-hidden', 'true');
  clearIcon.textContent = '×';
  clear.append(clearIcon);
  list.id = `${id}-results`;
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  status.setAttribute('role', 'status');
  const field = document.createElement('div');
  field.className = 'place-search-field';
  field.append(input, clear);
  root.append(label, field, list, status);
  return { root, input, clear, list, status };
}

export function createWalkPanel(options: WalkPanelOptions): WalkPanelController {
  const panel = document.createElement('section');
  panel.id = 'walk-panel';
  panel.className = 'walk-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'walk-panel-heading');

  const header = document.createElement('div');
  header.className = 'walk-panel-header';
  const heading = document.createElement('h2');
  heading.id = 'walk-panel-heading';
  heading.tabIndex = -1;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'walk-panel-toggle';
  toggle.setAttribute('aria-controls', 'walk-panel-content');
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'walk-panel-close';
  const closeIcon = document.createElement('span');
  closeIcon.className = 'walk-panel-close-icon';
  closeIcon.setAttribute('aria-hidden', 'true');
  closeIcon.textContent = '×';
  closeButton.append(closeIcon);
  const content = document.createElement('div');
  content.id = 'walk-panel-content';
  content.className = 'walk-panel-content';
  const fields = document.createElement('div');
  fields.className = 'walk-panel-fields';
  const start = createField('start');
  const finish = createField('finish');
  fields.append(start.root, finish.root);

  const actions = document.createElement('div');
  actions.className = 'walk-panel-actions';
  const swap = document.createElement('button');
  const clear = document.createElement('button');
  swap.type = clear.type = 'button';
  const loadStatus = document.createElement('p');
  loadStatus.className = 'walk-load-status';
  loadStatus.setAttribute('role', 'status');
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.hidden = true;
  const resultText = document.createElement('p');
  resultText.className = 'walk-result';
  resultText.setAttribute('role', 'status');
  resultText.setAttribute('aria-live', 'polite');
  const attribution = document.createElement('a');
  attribution.className = 'walk-attribution';
  attribution.href = 'https://www.openstreetmap.org/copyright';
  attribution.target = '_blank';
  attribution.rel = 'noopener noreferrer';
  actions.append(swap, clear);
  header.append(heading, toggle, closeButton);
  content.append(fields, actions, loadStatus, retry, attribution);
  panel.append(header, content, resultText);
  document.body.append(panel);

  let selectedStart: Place | undefined;
  let selectedFinish: Place | undefined;
  let returnFocusTo: HTMLElement | undefined;
  let network: WalkwaysData | undefined;
  let router: ReturnType<typeof createWalkRouter> | undefined;
  let currentResult: WalkRouteResult | undefined;
  let loadFailed = false;
  let expanded = true;
  let startMarker: WalkPlaceMarker | undefined;
  let destinationMarker: WalkPlaceMarker | undefined;

  const startSearch = setUpPlaceSearch(
    start.input, start.clear, start.list, start.status, options.places,
    place => { selectedStart = place; renderRoute(); },
    undefined, options.getPlaceName,
  );
  const finishSearch = setUpPlaceSearch(
    finish.input, finish.clear, finish.list, finish.status, options.places,
    place => { selectedFinish = place; renderRoute(); },
    undefined, options.getPlaceName,
  );

  function text() {
    return TEXT[options.getLanguage()];
  }

  function updateLabels(): void {
    const copy = text();
    heading.textContent = copy.heading;
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', expanded ? copy.collapse : copy.expand);
    toggle.textContent = expanded ? '▴' : '▾';
    content.hidden = !expanded;
    closeButton.setAttribute('aria-label', copy.close);
    start.root.querySelector('label')!.textContent = copy.start;
    finish.root.querySelector('label')!.textContent = copy.finish;
    start.input.placeholder = finish.input.placeholder = copy.placeholder;
    start.clear.setAttribute('aria-label', copy.clearField);
    finish.clear.setAttribute('aria-label', copy.clearField);
    swap.textContent = copy.swap;
    clear.textContent = copy.clear;
    retry.textContent = copy.retry;
    attribution.textContent = copy.attribution;
    startSearch.refresh();
    finishSearch.refresh();
  }

  function setExpanded(next: boolean, fit = true): void {
    expanded = next;
    content.hidden = !next;
    toggle.setAttribute('aria-expanded', String(next));
    updateLabels();
    if (fit) fitCurrentRoute();
  }

  function setSelected(which: 'start' | 'finish', place: Place | undefined): void {
    if (which === 'start') {
      selectedStart = place;
      start.input.value = place ? options.getPlaceName(place) : '';
      start.clear.hidden = !place;
    } else {
      selectedFinish = place;
      finish.input.value = place ? options.getPlaceName(place) : '';
      finish.clear.hidden = !place;
    }
  }

  function clearPlaceMarkers(): void {
    startMarker?.remove();
    destinationMarker?.remove();
    startMarker = undefined;
    destinationMarker = undefined;
  }

  function syncPlaceMarkers(): void {
    if (!options.createPlaceMarker || !currentResult?.ok || !selectedStart || !selectedFinish) {
      clearPlaceMarkers();
      return;
    }
    if (startMarker) startMarker.moveTo(selectedStart);
    else startMarker = options.createPlaceMarker(selectedStart, 'start');
    if (destinationMarker) destinationMarker.moveTo(selectedFinish);
    else destinationMarker = options.createPlaceMarker(selectedFinish, 'destination');
  }

  function displayedResult(): WalkRouteResult | undefined {
    if (!currentResult?.ok || !selectedStart || !selectedFinish) return currentResult;
    const startSnap = currentResult.connectors.start.at(-1) ?? currentResult.coordinates[0] ?? selectedStart.geometry.coordinates;
    const finishSnap = currentResult.connectors.finish[0] ?? currentResult.coordinates.at(-1) ?? selectedFinish.geometry.coordinates;
    return {
      ...currentResult,
      connectors: {
        start: [selectedStart.geometry.coordinates, startSnap],
        finish: [finishSnap, selectedFinish.geometry.coordinates],
      },
    };
  }

  function drawCurrent(): void {
    if (!options.map) return;
    drawWalkRoute(options.map, displayedResult(), options.isDark());
  }

  function fitCurrentRoute(): void {
    const result = displayedResult();
    if (!result?.ok) return;
    options.fitRoute?.([
      ...result.coordinates,
      ...result.connectors.start,
      ...result.connectors.finish,
    ], panel);
  }

  let observedPanelSize = '';
  const panelResizeObserver = new ResizeObserver(entries => {
    const { width, height } = entries[0]!.contentRect;
    const nextSize = `${width}/${height}`;
    if (nextSize === observedPanelSize) return;
    observedPanelSize = nextSize;
    if (!panel.hidden) fitCurrentRoute();
  });
  panelResizeObserver.observe(panel);

  function renderRoute(): void {
    if (!router || !selectedStart || !selectedFinish) {
      currentResult = undefined;
      resultText.textContent = loadFailed ? text().loadFailed : text().choose;
      resultText.hidden = !loadFailed;
      drawCurrent();
      syncPlaceMarkers();
      return;
    }
    loadFailed = false;
    currentResult = router(selectedStart, selectedFinish, options.getNow());
    resultText.hidden = false;
    if (currentResult.ok) {
      resultText.textContent = `${text().about} ${roundDistance(currentResult.metres)} ${text().metres} · ${currentResult.walkingMinutes} ${text().minutes}`;
      drawCurrent();
      syncPlaceMarkers();
      fitCurrentRoute();
      return;
    }
    resultText.textContent = currentResult.reason === 'place-not-connected' ? text().placeNotConnected
      : currentResult.reason === 'disconnected' ? text().disconnected
      : currentResult.reason === 'blocked-by-closure' ? text().blockedByClosure
      : text().samePlace;
    drawCurrent();
    syncPlaceMarkers();
  }

  async function loadNetwork(): Promise<void> {
    if (router) return;
    retry.hidden = true;
    loadFailed = false;
    loadStatus.textContent = text().loading;
    try {
      const url = new URL(import.meta.env.BASE_URL + 'walkways.json', window.location.href);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Walking network request failed (HTTP ${response.status})`);
      network = await response.json() as WalkwaysData;
      const graph = buildWalkGraph(network);
      const roads = options.closures.filter((closure): closure is RoadClosure => 'line' in closure);
      router = createWalkRouter(graph, network, options.places, roads);
      loadStatus.textContent = '';
      if (!panel.hidden) renderRoute();
    } catch (error) {
      network = undefined;
      router = undefined;
      loadFailed = true;
      console.error('Could not load walking directions data.', error);
      loadStatus.textContent = text().loadFailed;
      resultText.textContent = text().loadFailed;
      resultText.hidden = false;
      retry.hidden = false;
      syncPlaceMarkers();
    }
  }

  function close(restoreFocus = true): void {
    panel.hidden = true;
    document.body.classList.remove('walk-directions-open');
    setExpanded(true, false);
    start.input.blur();
    finish.input.blur();
    selectedStart = undefined;
    selectedFinish = undefined;
    currentResult = undefined;
    network = undefined;
    router = undefined;
    start.input.value = '';
    finish.input.value = '';
    start.clear.hidden = true;
    finish.clear.hidden = true;
    resultText.textContent = '';
    loadStatus.textContent = '';
    retry.hidden = true;
    loadFailed = false;
    resultText.hidden = false;
    clearPlaceMarkers();
    if (options.map) clearWalkRoute(options.map);
    options.onClose?.();
    const focus = returnFocusTo;
    returnFocusTo = undefined;
    if (restoreFocus && focus?.isConnected) focus.focus();
  }

  start.input.addEventListener('input', () => {
    if (selectedStart && start.input.value !== options.getPlaceName(selectedStart)) selectedStart = undefined;
    renderRoute();
  });
  finish.input.addEventListener('input', () => {
    if (selectedFinish && finish.input.value !== options.getPlaceName(selectedFinish)) selectedFinish = undefined;
    renderRoute();
  });
  start.clear.addEventListener('click', () => { selectedStart = undefined; renderRoute(); });
  finish.clear.addEventListener('click', () => { selectedFinish = undefined; renderRoute(); });
  swap.addEventListener('click', () => {
    const previous = selectedStart;
    setSelected('start', selectedFinish);
    setSelected('finish', previous);
    start.input.blur();
    finish.input.blur();
    renderRoute();
  });
  clear.addEventListener('click', () => {
    start.clear.click();
    finish.clear.click();
    start.input.blur();
    finish.input.blur();
  });
  closeButton.addEventListener('click', () => close());
  toggle.addEventListener('click', () => setExpanded(!expanded));
  retry.addEventListener('click', () => void loadNetwork());
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  updateLabels();

  return {
    async open(destination, trigger) {
      returnFocusTo = trigger;
      panel.hidden = false;
      document.body.classList.add('walk-directions-open');
      setExpanded(true);
      updateLabels();
      if (destination) setSelected('finish', destination);
      if (destination) start.input.focus();
      else heading.focus();
      await loadNetwork();
      if (!panel.hidden && !currentResult) renderRoute();
    },
    close,
    refresh() {
      updateLabels();
      renderRoute();
    },
    refreshRoute: renderRoute,
    styleLoaded: drawCurrent,
  };
}
