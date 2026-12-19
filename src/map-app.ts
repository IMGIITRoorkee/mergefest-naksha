import {
  FullscreenControl,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type GeoJSONSourceSpecification,
  type LayerSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { highlightBuilding } from './building-highlight.ts';
import { entranceMarkers } from './entrances.ts';
import { basemap, campusTileUrls } from './basemap.ts';
import { CAMPUS_CENTER, MAP_BOUNDS } from './campus.ts';
import { CATEGORIES } from './categories.ts';
import { formatDigipin } from './digipin.ts';
import {
  describeNearestPlace,
  formatCoordinates,
  formatPinHash,
  lookUpPin,
  pinAt,
  pinHashCode,
  pinShareUrl,
  type DroppedPin,
} from './dropped-pin.ts';
import { eventList } from './event-list.ts';
import {
  eventsOnDay,
  eventsToShow,
  formatDay,
  groupByPlace,
  nextChange,
  type CampusEvent,
} from './events.ts';
import type { Holiday } from './holidays.ts';
import { createLongPress, listenForLongPress, type ScreenPoint } from './long-press.ts';
import {
  BasemapLoader,
  checkTileAvailability,
  ensurePlaceLayers,
  FALLBACK_STYLE,
  watchMapContext,
} from './map-fallback.ts';
import { moveMap } from './move-map.ts';
import { getOpenPlaceIds } from './open-now.ts';
import { osmUrl } from './osm.ts';
import { clearedPlaceUrl, parsePlaceId, placeShareUrl } from './place-link.ts';
import { setUpPlaceList } from './place-list.ts';
import { setUpPlaceSearch } from './place-search.ts';
import type { Place, PlaceCollection } from './places.ts';
import { fitPopupWidth, fullPopupShift, popupShift, POPUP_WIDTH } from './popup-placement.ts';
import { setUpPrint } from './print.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import { setUpSavedPlaces, type SavedPlaces, type SavedPlacesUi } from './saved-places.ts';
import { linksToSomething, readSavedView, saveView } from './saved-view.ts';
import { createLinkControl } from './share-place.ts';

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

export interface MapAppOptions {
  places: PlaceCollection;
  rankedPlaces: PlaceCollection;
  events: CampusEvent[];
  holidays: Holiday[];
  previewDay: string | null;
  mapRoot: URL;
  initialId: string | undefined;
  initialPlace: Place | undefined;
  findPlace: (id: string | undefined) => Place | undefined;
  mapElement: HTMLDivElement;
  mapTools: HTMLElement;
  titleCard: HTMLElement;
  moreButton: HTMLButtonElement;
  titlePanel: HTMLElement;
  compact: MediaQueryList;
  status: HTMLDivElement;
  noWebgl: HTMLElement;
  openNowButton: HTMLButtonElement;
  openNowNote: HTMLParagraphElement;
  listButton: HTMLButtonElement;
  listDialog: HTMLDialogElement;
  placeNotice: HTMLElement;
  printButton: HTMLButtonElement;
  pinButton: HTMLButtonElement;
  searchInput: HTMLInputElement;
  searchClear: HTMLButtonElement;
  searchResults: HTMLUListElement;
  searchStatus: HTMLParagraphElement;
  savedPlaces: SavedPlaces | undefined;
  savedContainer: HTMLDivElement;
  getSavedPlacesUi: () => SavedPlacesUi | undefined;
  setSavedPlacesUi: (ui: SavedPlacesUi | undefined) => void;
  getLastHandledHash: () => string;
  setLastHandledHash: (hash: string) => void;
  focusWhenNoChips: () => HTMLElement;
  showActions: (open: boolean) => void;
  showNotice: (message: string) => void;
  showPlaceNotFound: (id: string) => void;
  hidePlaceNotFound: () => void;
  rememberPlace: (place: Place) => void;
  openFallbackPlace: (place: Place, updateHistory?: boolean) => void;
  clearFallbackPlace: () => void;
  showTextView: () => void;
  syncFallbackFromLocation: () => void;
  prefersReducedMotion: () => boolean;
  positionBelowTitleCard: () => void;
  appendHours: (root: HTMLElement, raw?: string) => number | undefined;
  createReportLink: (place: Place) => HTMLAnchorElement;
  createPlaceActions: (place: Place) => HTMLElement;
  getIsDark: () => boolean;
  setOnThemeChange: (cb: () => void) => void;
  onReady: () => void;
}

export function startMapApp({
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
  printButton,
  pinButton,
  searchInput,
  searchClear,
  searchResults,
  searchStatus,
  savedPlaces,
  savedContainer,
  getSavedPlacesUi,
  setSavedPlacesUi,
  getLastHandledHash,
  setLastHandledHash,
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
  getIsDark,
  setOnThemeChange,
  onReady,
}: MapAppOptions): void {
  // What's on, by place id. refreshEvents() keeps it up to date.
  let eventsByPlace = new Map<string, CampusEvent[]>();
  let eventTimer: ReturnType<typeof setTimeout> | undefined;

  const savedView = linksToSomething(window.location) ? undefined : readSavedView();

  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: initialPlace ? initialPlace.geometry.coordinates : (savedView?.center ?? CAMPUS_CENTER),
    zoom: initialPlace ? 17 : (savedView?.zoom ?? 15.5),
    bearing: savedView?.bearing ?? 0,
    pitch: savedView?.pitch ?? 0,
    minZoom: 14,
    maxBounds: MAP_BOUNDS,
  });

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    saveView({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new ResetNorthControl(), 'bottom-right');
  if (document.fullscreenEnabled) {
    map.addControl(new FullscreenControl({ container: document.documentElement }), 'bottom-right');
  }
  const legend = renderLegend(compact);

  function categoryColor(dark: boolean): ExpressionSpecification {
    return [
      'match',
      ['get', 'category'],
      ...Object.entries(CATEGORIES).flatMap(([key, entry]) => [key, dark ? entry.darkColor : entry.color]),
      dark ? '#a0aab4' : '#555555',
    ] as unknown as ExpressionSpecification;
  }

  function categoryIconSvg(iconMarkup: string, stroke: string, size = 48): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${iconMarkup}</svg>`;
  }

  let usingRemoteStyle = false;
  function loadCategoryIcons(): void {
    const stroke = getIsDark() ? '#0c0c0c' : '#ffffff';
    for (const [key, { icon }] of Object.entries(CATEGORIES)) {
      const id = `icon-${key}`;
      const image = new Image(48, 48);
      image.onload = () => {
        if (!map.getSource('places')) return;
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, image, { pixelRatio: 3 });
      };
      image.onerror = () => {
        // Places still render as plain dots if an icon fails to load.
      };
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke))}`;
    }
  }

  const LABEL_ZOOM_FILTER: ExpressionSpecification = ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]];
  let openNowOnly = false;
  let openNowTimer: number | undefined;

  function applyOpenNowFilter(): void {
    const openIds = openNowOnly ? getOpenPlaceIds(places.features, new Date(), holidays) : undefined;
    const idFilter: ExpressionSpecification | undefined = openIds
      ? ['in', ['get', 'id'], ['literal', openIds]]
      : undefined;
    if (map.getLayer('places')) map.setFilter('places', idFilter ?? null);
    if (map.getLayer('place-icons')) map.setFilter('place-icons', idFilter ?? null);
    if (map.getLayer('place-labels')) map.setFilter('place-labels', idFilter ?? null);
    if (map.getLayer('event-rings')) map.setFilter('event-rings', idFilter ?? null);
    syncFallbackLabels(openIds ? new Set(openIds) : undefined);
    if (map.getLayer('place-labels')) {
      map.setFilter('place-labels', idFilter ? ['all', LABEL_ZOOM_FILTER, idFilter] : LABEL_ZOOM_FILTER);
    }
  }

  function setOpenNow(enabled: boolean): void {
    openNowOnly = enabled;
    openNowButton.setAttribute('aria-pressed', String(enabled));
    openNowNote.hidden = !enabled;
    positionBelowTitleCard();
    window.clearInterval(openNowTimer);
    openNowTimer = undefined;
    if (enabled) {
      openNowTimer = window.setInterval(applyOpenNowFilter, 15_000);
    }
    applyOpenNowFilter();
  }

  openNowButton.addEventListener('click', () => setOpenNow(!openNowOnly));

  function addPlaces(): void {
    if (map.getSource('places')) return;
    const isDark = getIsDark();
    loadCategoryIcons();
    const layers: LayerSpecification[] = [
      {
        id: 'places',
        type: 'circle',
        source: 'places',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10],
          'circle-color': categoryColor(isDark),
          'circle-stroke-width': 2,
          'circle-stroke-color': isDark ? '#14181d' : '#ffffff',
        },
      },
      {
        id: 'place-icons',
        type: 'symbol',
        source: 'places',
        minzoom: 15.5,
        layout: {
          'icon-image': ['concat', 'icon-', ['get', 'category']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.65, 18, 0.95],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    ];
    if (usingRemoteStyle) {
      layers.push({
        id: 'place-labels',
        type: 'symbol',
        source: 'places',
        minzoom: 14,
        filter: ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 16, 12],
          'text-variable-anchor': [
            'bottom',
            'top',
            'left',
            'right',
            'top-left',
            'top-right',
            'bottom-left',
            'bottom-right',
          ],
          'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 14, 0.7, 16, 0.7, 18, 1.4],
          'text-justify': 'auto',
          'text-max-width': 10,
          'text-padding': 0,
          'text-optional': true,
          'symbol-sort-key': ['get', '_sortKey'],
        },
        paint: {
          'text-color': isDark ? '#e6edf3' : '#1f2a33',
          'text-halo-color': isDark ? '#0c0c0c' : '#ffffff',
          'text-halo-width': 1.5,
        },
      });
    }

    ensurePlaceLayers(
      () => Boolean(map.getSource('places')),
      (source) => map.addSource('places', source),
      (id) => Boolean(map.getLayer(id)),
      (layer) => map.addLayer(layer),
      { type: 'geojson', data: rankedPlaces } satisfies GeoJSONSourceSpecification,
      layers,
    );

    // A ring around each place with something on, drawn under its dot.
    map.addSource('event-places', { type: 'geojson', data: eventPlaces() });
    map.addLayer(
      {
        id: 'event-rings',
        type: 'circle',
        source: 'event-places',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 9, 18, 14],
          'circle-opacity': 0,
          'circle-stroke-width': 3,
          'circle-stroke-color': isDark ? '#ffa94d' : '#c2410c',
        },
      },
      'places',
    );
  }

  const labels = places.features.map(({ properties, geometry }) => {
    const element = document.createElement('span');
    element.className = 'fallback-label';
    element.textContent = properties.name;
    return new Marker({ element, anchor: 'top', offset: [0, 10] }).setLngLat(geometry.coordinates);
  });
  function syncFallbackLabels(openIds?: Set<string>): void {
    labels.forEach((label, index) => {
      const id = places.features[index]?.properties.id;
      const isVisible = !usingRemoteStyle && (!openIds || (id !== undefined && openIds.has(id)));
      if (isVisible) label.addTo(map);
      else label.remove();
    });
  }

  map.on('load', () => {
    addPlaces();
    syncFallbackLabels();
    onReady();
    void basemapLoader.load();
  });
  map.on('style.load', () => {
    if (!usingRemoteStyle && map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', getIsDark() ? '#1b222a' : '#e9e6df');
    }
    addPlaces();
    applyOpenNowFilter();
    if (usingRemoteStyle) updateBasemapTheme();
  });

  const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
  const basemapLoader = new BasemapLoader({
    async fetchStyle(signal) {
      await checkTileAvailability(campusTileUrls(mapRoot), signal);
      return basemap(mapRoot, getIsDark(), places.features);
    },
    async applyStyle(style) {
      usingRemoteStyle = true;
      map.setStyle(style, { diff: false });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        map.setStyle(FALLBACK_STYLE, { diff: false });
      }
    },
    setError(visible) {
      if (status.hidden === !visible) return;
      status.hidden = !visible;
    },
    setBusy(busy) {
      retryButton.disabled = busy;
    },
  });
  retryButton.addEventListener('click', () => void basemapLoader.load());

  map.on('click', 'places', (event) => {
    if (mapTools.hidden) return;
    const id = event.features?.[0]?.properties.id;
    const place = findPlace(typeof id === 'string' ? id : undefined);
    if (place) openPopup(place, map.getCanvas());
  });
  map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
  // A press this close to a place's dot is meant for the dot, not for a pin.
  const DOT_HIT_PX = 12;
  function isOnPlaceDot({ x, y }: ScreenPoint): boolean {
    if (!map.getLayer('places')) return false;
    return (
      map.queryRenderedFeatures(
        [
          [x - DOT_HIT_PX, y - DOT_HIT_PX],
          [x + DOT_HIT_PX, y + DOT_HIT_PX],
        ],
        { layers: ['places'] },
      ).length > 0
    );
  }
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  let openedPopup: Popup | undefined;
  let openedPlace: Place | undefined;
  let cancelMove: (() => void) | undefined;
  let suppressCloseHistory = false;

  function closePopupWithoutHistory(): void {
    const previous = openedPopup;
    if (!previous) return;
    suppressCloseHistory = true;
    previous.remove();
    suppressCloseHistory = false;
  }

  function selectPlace(place: Place, returnFocusTo: HTMLElement): void {
    showActions(false);
    if (!noWebgl.hidden) return openFallbackPlace(place);
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      prefersReducedMotion(),
      () => openPopup(place, returnFocusTo),
    );
  }
  setUpPlaceList(listButton, listDialog, places.features, (place) => selectPlace(place, listButton));
  // Paper is white, so the printed map is always the light one.
  setUpPrint(printButton, places.features, basemap(mapRoot, false, places.features));

  const addButton = document.querySelector<HTMLButtonElement>('#add-place-button')!;
  const contextStatus = document.querySelector<HTMLElement>('#context-status')!;
  watchMapContext(map, (visible) => {
    mapElement.inert = visible;
    legend.hidden = addButton.hidden = visible;
    const editor = document.getElementById('place-editor');
    if (editor) {
      editor.inert = visible;
      mapTools.hidden = !visible;
    }
    if (visible) {
      cancelMove?.();
      closePopupWithoutHistory();
      listDialog.close();
      showActions(false);
      contextStatus.textContent = 'Map interrupted. Search or choose a place below while the map recovers.';
      showTextView();
      syncFallbackFromLocation();
    } else {
      const focusedList = noWebgl.contains(document.activeElement);
      contextStatus.textContent = '';
      clearFallbackPlace();
      noWebgl.hidden = true;
      listButton.hidden = printButton.hidden = false;
      openNowButton.hidden = false;
      openNowNote.hidden = !openNowOnly;
      if (editor) editor.querySelector<HTMLButtonElement>('#close-editor')?.focus();
      else restoreSelection(focusedList);
    }
  });

  function restoreSelection(focusedList: boolean): void {
    const place = findPlace(parsePlaceId(window.location.hash));
    if (place) {
      map.jumpTo({ center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) });
      openPopup(place, map.getCanvas(), { updateHistory: false, focus: document.activeElement !== searchInput });
    } else if (focusedList) map.getCanvas().focus();
  }

  addButton.hidden = false;
  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      const { openPlaceEditor } = await import('./place-editor.ts');
      if (!noWebgl.hidden) return;
      cancelMove?.();
      openedPopup?.remove();
      mapTools.hidden = true;
      openPlaceEditor(map, places.features, () => {
        mapTools.hidden = false;
        showActions(true);
        addButton.focus();
        restoreSelection(false);
      });
    } catch {
      mapTools.hidden = false;
      addButton.textContent = 'Retry loading place editor';
    } finally {
      addButton.disabled = false;
    }
  });

  let lastInputWasTouch = false;
  document.addEventListener(
    'pointerdown',
    (event) => {
      lastInputWasTouch = event.pointerType === 'touch';
    },
    { capture: true },
  );
  document.addEventListener(
    'keydown',
    () => {
      lastInputWasTouch = false;
    },
    { capture: true },
  );

  setUpPlaceSearch(
    searchInput,
    searchClear,
    searchResults,
    searchStatus,
    places.features,
    (place) => selectPlace(place, searchInput),
    (code) => {
      showActions(false);
      showPinFromCode(code, searchInput);
    },
  );
  setSavedPlacesUi(setUpSavedPlaces(savedPlaces, savedContainer, places.features, selectPlace, focusWhenNoChips));

  function updateBasemapTheme(): void {
    for (const layer of basemap(mapRoot, getIsDark(), places.features).layers) {
      if (!map.getLayer(layer.id) || !('paint' in layer) || !layer.paint) continue;
      for (const [name, value] of Object.entries(layer.paint)) {
        map.setPaintProperty(layer.id, name as Parameters<MapLibreMap['setPaintProperty']>[1], value);
      }
    }
  }

  setOnThemeChange(() => {
    if (!map.getSource('places')) {
      map.once('style.load', () => {
        const isDark = getIsDark();
        if (map.getLayer('background')) {
          map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
        }
        if (map.getLayer('places')) {
          map.setPaintProperty('places', 'circle-color', categoryColor(isDark));
          map.setPaintProperty('places', 'circle-stroke-color', isDark ? '#14181d' : '#ffffff');
        }
        if (map.getLayer('place-labels')) {
          map.setPaintProperty('place-labels', 'text-color', isDark ? '#e6edf3' : '#1f2a33');
          map.setPaintProperty('place-labels', 'text-halo-color', isDark ? '#0c0c0c' : '#ffffff');
        }
        if (map.getLayer('event-rings')) {
          map.setPaintProperty('event-rings', 'circle-stroke-color', isDark ? '#ffa94d' : '#c2410c');
        }
        loadCategoryIcons();
        if (usingRemoteStyle) updateBasemapTheme();
      });
      return;
    }
    const isDark = getIsDark();
    if (map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    if (map.getLayer('places')) {
      map.setPaintProperty('places', 'circle-color', categoryColor(isDark));
      map.setPaintProperty('places', 'circle-stroke-color', isDark ? '#14181d' : '#ffffff');
    }
    if (map.getLayer('place-labels')) {
      map.setPaintProperty('place-labels', 'text-color', isDark ? '#e6edf3' : '#1f2a33');
      map.setPaintProperty('place-labels', 'text-halo-color', isDark ? '#0c0c0c' : '#ffffff');
    }
    if (map.getLayer('event-rings')) {
      map.setPaintProperty('event-rings', 'circle-stroke-color', isDark ? '#ffa94d' : '#c2410c');
    }
    loadCategoryIcons();
    if (usingRemoteStyle) updateBasemapTheme();
  });

  function eventPlaces(): PlaceCollection {
    return { ...places, features: places.features.filter((place) => eventsByPlace.has(place.properties.id)) };
  }

  function refreshEvents(): void {
    const now = Date.now();
    const shown = previewDay ? eventsOnDay(events, previewDay) : eventsToShow(events, now);
    eventsByPlace = groupByPlace(shown);
    map.getSource<GeoJSONSource>('event-places')?.setData(eventPlaces());
    if (openedPopup?.isOpen() && openedPlace) refreshPopupEvents(openedPopup, openedPlace);

    clearTimeout(eventTimer);
    if (!previewDay) eventTimer = setTimeout(refreshEvents, nextChange(events, now) - now);
  }

  function refreshPopupEvents(popup: Popup, place: Place): void {
    const root = popup.getElement().querySelector<HTMLElement>('.place');
    if (!root) return;
    const old = root.querySelector('.place-events');
    const fresh = placeEvents(place);
    const hadFocus = old?.contains(document.activeElement) ?? false;
    if (old && fresh) old.replaceWith(fresh);
    else if (old) old.remove();
    else if (fresh) root.querySelector('.place-category')?.after(fresh);
    if (hadFocus) root.focus({ preventScroll: true });
    keepPopupClear(popup);
  }

  function placeEvents(place: Place): HTMLElement | undefined {
    const here = eventsByPlace.get(place.properties.id);
    if (!here) return undefined;
    const heading = previewDay ? formatDay(previewDay) : 'Today';
    const link = placeShareUrl(location, place.properties.id);
    return eventList(here, heading, previewDay ? null : Date.now(), place.properties.name, link);
  }

  refreshEvents();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshEvents();
  });

  if (previewDay) {
    const note = document.createElement('p');
    note.className = 'preview-note';
    note.append(`Previewing events for ${formatDay(previewDay)}. `);
    const back = document.createElement('a');
    back.href = location.pathname;
    back.textContent = 'Back to today';
    note.append(back);
    titleCard.after(note);
  }

  const GAP = 8;

  function measurePopupShift(popup: Popup, fullOnly = false): [number, number] | undefined {
    const element = popup.getElement();
    const box = element.getBoundingClientRect();
    const title = element.querySelector('.place h2')!.getBoundingClientRect();
    const close = element.querySelector('.maplibregl-popup-close-button')!.getBoundingClientRect();
    const essential = {
      left: Math.min(title.left, close.left),
      top: Math.min(title.top, close.top),
      right: Math.max(title.right, close.right),
      bottom: Math.max(title.bottom, close.bottom),
    };
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const covers = [mapTools, legend, ...map.getContainer().querySelectorAll<HTMLElement>('.maplibregl-ctrl')]
      .map((element) => element.getBoundingClientRect())
      .filter((c) => c.width && c.height);
    const entrances = [...map.getContainer().querySelectorAll('.maplibregl-marker.entrance-badge')].map((marker) =>
      marker.getBoundingClientRect(),
    );
    if (entrances.length) {
      const shift = fullPopupShift(box, covers, { width, height }, GAP, entrances);
      if (shift) return shift;
    }
    return fullOnly
      ? fullPopupShift(box, covers, { width, height }, GAP)
      : popupShift(box, essential, covers, { width, height }, GAP);
  }

  function keepPopupClear(popup: Popup): void {
    if (popup.getMaxWidth() === `${POPUP_WIDTH}px`) {
      const shift = measurePopupShift(popup, true);
      if (shift && Math.abs(shift[0]) < 1 && Math.abs(shift[1]) < 1) return;
    }

    const card = mapTools.getBoundingClientRect();
    const top = Math.ceil(card.bottom) + GAP;
    popup.setPadding({ top, bottom: 0, left: 0, right: 0 });

    const shift = fitPopupWidth(
      (width) => {
        const maxWidth = `${width}px`;
        if (popup.getMaxWidth() !== maxWidth) popup.setMaxWidth(maxWidth);
      },
      (fullOnly) => measurePopupShift(popup, fullOnly),
    );
    if (!shift || (Math.abs(shift[0]) < 1 && Math.abs(shift[1]) < 1)) return;

    const from = map.getCenter();
    const dot = map.project(popup.getLngLat());
    if (dot.x < card.right + GAP && dot.y < top) map.panBy([0, dot.y - top], { duration: 0 });
    for (let step = 0; step < 6; step++) {
      const shift = measurePopupShift(popup);
      if (!shift) break;
      const [x, y] = shift;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break;
      map.panBy([-x, -y], { duration: 0 });
      popup.setLngLat(popup.getLngLat());
    }

    const to = map.getCenter();
    if (from.lng === to.lng && from.lat === to.lat) return;
    map.jumpTo({ center: from });
    map.easeTo({ center: to, duration: 300 });
  }

  let pin: DroppedPin | undefined;
  let pinMarker: Marker | undefined;
  let pinCard: Popup | undefined;

  function openPopup(
    place: Place,
    returnFocusTo: HTMLElement,
    { updateHistory = true, focus = true }: { updateHistory?: boolean; focus?: boolean } = {},
  ): void {
    hidePlaceNotFound();
    closePopupWithoutHistory();
    closePinCard();

    if (updateHistory) rememberPlace(place);

    getSavedPlacesUi()?.opened(place);
    const { element: content, cleanup } = popupContent(place);
    const popup = new Popup({ offset: 12, maxWidth: `${POPUP_WIDTH}px`, focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;
    openedPlace = place;

    keepPopupClear(popup);
    let frame: number | undefined;
    const onResize = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (openedPopup === popup) keepPopupClear(popup);
      });
    };
    const watched = [legend, mapTools, popup.getElement()];
    const dimensions = () =>
      watched
        .map((element) => {
          const box = element.getBoundingClientRect();
          return `${box.width}/${box.height}`;
        })
        .join(';');
    let previousDimensions = dimensions();
    const overlayObserver = new ResizeObserver(() => {
      const next = dimensions();
      if (previousDimensions === next) return;
      previousDimensions = next;
      onResize();
    });
    for (const element of watched) overlayObserver.observe(element);
    const weeklyHours = content.querySelector('.weekly-hours');
    weeklyHours?.addEventListener('toggle', onResize);
    map.on('resize', onResize);
    popup.on('close', () => {
      overlayObserver.disconnect();
      weeklyHours?.removeEventListener('toggle', onResize);
      map.off('resize', onResize);
      if (frame !== undefined) cancelAnimationFrame(frame);
    });

    popup.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') popup.remove();
    });
    const showEntrances = entranceMarkers(map, popup, content, onResize);

    let clearHighlight: (() => void) | undefined;
    const startHighlight = (): void => {
      if (clearHighlight || openedPopup !== popup || !usingRemoteStyle || !map.getSource('openmaptiles')) return;
      map.off('idle', startHighlight);
      clearHighlight = highlightBuilding(map, place.geometry.coordinates, showEntrances);
    };
    startHighlight();
    if (!clearHighlight) map.on('idle', startHighlight);

    popup.on('close', () => {
      cleanup?.();
      map.off('idle', startHighlight);
      clearHighlight?.();
      if (openedPopup === popup) {
        openedPopup = undefined;
        if (!suppressCloseHistory && parsePlaceId(window.location.hash) !== undefined) {
          history.pushState(null, '', clearedPlaceUrl(window.location));
          setLastHandledHash(window.location.hash);
        }
      }
      if (document.activeElement !== document.body) return;
      const target = lastInputWasTouch && returnFocusTo === searchInput ? map.getCanvas() : returnFocusTo;
      if (target === listButton && titlePanel.hidden) moreButton.focus();
      else if (!target.isConnected) focusWhenNoChips().focus();
      else target.focus();
    });
    if (focus) content.focus({ preventScroll: true });
  }

  if (initialPlace) {
    openPopup(initialPlace, map.getCanvas(), { updateHistory: false });
  } else if (initialId !== undefined) {
    showPlaceNotFound(initialId);
  }

  function syncFromLocation(): void {
    if (window.location.hash === getLastHandledHash()) return;
    setLastHandledHash(window.location.hash);
    if (!noWebgl.hidden) return syncFallbackFromLocation();

    const pinCode = pinHashCode(window.location.hash);
    if (pinCode !== undefined) {
      showPinFromCode(pinCode, map.getCanvas(), { updateHistory: false });
      return;
    }
    removePin({ updateHistory: false });

    const id = parsePlaceId(window.location.hash);
    if (id === undefined) {
      hidePlaceNotFound();
      cancelMove?.();
      closePopupWithoutHistory();
      return;
    }

    const place = findPlace(id);
    if (!place) {
      cancelMove?.();
      closePopupWithoutHistory();
      showPlaceNotFound(id);
      return;
    }

    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      prefersReducedMotion(),
      () => openPopup(place, map.getCanvas(), { updateHistory: false }),
    );
  }

  window.addEventListener('popstate', syncFromLocation);
  window.addEventListener('hashchange', syncFromLocation);

  const PIN_CARD_OFFSET = {
    top: [0, 4],
    'top-left': [4, 4],
    'top-right': [-4, 4],
    bottom: [0, -44],
    'bottom-left': [4, -44],
    'bottom-right': [-4, -44],
    left: [16, -22],
    right: [-16, -22],
    center: [0, 0],
  } satisfies Record<string, [number, number]>;

  function closePinCard(): void {
    const card = pinCard;
    pinCard = undefined;
    card?.remove();
  }

  function removePin({ updateHistory = true }: { updateHistory?: boolean } = {}): void {
    if (!pin) return;
    closePinCard();
    pinMarker?.remove();
    pinMarker = undefined;
    pin = undefined;
    if (updateHistory && pinHashCode(window.location.hash) !== undefined) {
      history.pushState(null, '', clearedPlaceUrl(window.location));
      setLastHandledHash(window.location.hash);
    }
  }

  function dropPin(
    next: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    hidePlaceNotFound();
    cancelMove?.();
    closePopupWithoutHistory();
    removePin({ updateHistory: false });
    pin = next;
    const marker = new Marker({ color: '#c62828' }).setLngLat(next.point).addTo(map);
    const markerElement = marker.getElement();
    markerElement.setAttribute('role', 'button');
    markerElement.setAttribute('aria-label', `Dropped pin, DIGIPIN ${formatDigipin(next.code)}`);
    markerElement.tabIndex = 0;
    const reopen = (event: Event) => {
      event.stopPropagation();
      if (pin === next && !pinCard) openPinCard(next, markerElement);
    };
    markerElement.addEventListener('click', reopen);
    markerElement.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') reopen(event);
      if (event.key === 'Escape') removePin();
    });
    pinMarker = marker;
    openPinCard(next, returnFocusTo, { updateHistory });
  }

  function openPinCard(
    shown: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    closePopupWithoutHistory();
    closePinCard();
    if (updateHistory) {
      const nextHash = formatPinHash(shown);
      if (window.location.hash !== nextHash) history.pushState(null, '', nextHash);
      setLastHandledHash(window.location.hash);
    }

    const content = document.createElement('div');
    content.className = 'place dropped-pin-card';
    content.tabIndex = -1;
    const title = document.createElement('h2');
    title.textContent = 'Dropped pin';
    content.append(title);
    const nearest = describeNearestPlace(places.features, shown.point);
    if (nearest) {
      const line = document.createElement('p');
      line.className = 'dropped-pin-nearest';
      line.textContent = nearest;
      content.append(line);
    }
    const facts = document.createElement('dl');
    facts.className = 'dropped-pin-facts';
    for (const [term, value] of [
      ['DIGIPIN', formatDigipin(shown.code)],
      ['Coordinates', formatCoordinates(shown.point)],
    ] as const) {
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      dd.textContent = value;
      facts.append(dt, dd);
    }
    content.append(facts);
    const actions = document.createElement('div');
    actions.className = 'dropped-pin-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'place-share-button';
    remove.textContent = 'Remove pin';
    remove.addEventListener('click', () => removePin());
    actions.append(
      createLinkControl({
        buttonText: 'Copy link',
        buttonLabel: 'Copy a link to this pin',
        title: 'Dropped pin',
        url: () => pinShareUrl(window.location, shown),
        copyOnly: true,
      }),
      remove,
    );
    content.append(actions);

    const card = new Popup({
      offset: PIN_CARD_OFFSET,
      maxWidth: `${POPUP_WIDTH}px`,
      focusAfterOpen: false,
      closeOnClick: false,
    })
      .setLngLat(shown.point)
      .setDOMContent(content)
      .addTo(map);
    pinCard = card;
    keepPopupClear(card);
    card.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        removePin();
      }
    });
    card.on('close', () => {
      if (pinCard === card) pinCard = undefined;
      if (!content.contains(document.activeElement) && document.activeElement !== document.body) return;
      const target = returnFocusTo.isConnected ? returnFocusTo : map.getCanvas();
      const touchTarget = lastInputWasTouch && target === searchInput ? map.getCanvas() : target;
      touchTarget.focus({ preventScroll: true });
    });
    content.focus({ preventScroll: true });
  }

  function showPin(
    next: DroppedPin,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    cancelMove?.();
    closePopupWithoutHistory();
    cancelMove = moveMap(
      map,
      { center: next.point, zoom: Math.max(map.getZoom(), 18) },
      prefersReducedMotion(),
      () => dropPin(next, returnFocusTo, { updateHistory }),
    );
  }

  function showPinFromCode(
    code: string,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    const found = lookUpPin(code);
    if ('error' in found) {
      cancelMove?.();
      closePopupWithoutHistory();
      removePin({ updateHistory: false });
      showNotice(found.error);
      return;
    }
    showPin(found.pin, returnFocusTo, { updateHistory });
  }

  function dropPinAt(point: ScreenPoint): void {
    if (mapTools.hidden) return;
    const { lng, lat } = map.unproject([point.x, point.y]);
    const next = pinAt([lng, lat]);
    if (next) dropPin(next, map.getCanvas());
  }

  const longPress = createLongPress({
    canStart: (point) => !mapTools.hidden && !isOnPlaceDot(point),
    onLongPress: (point) => {
      navigator.vibrate?.(15);
      dropPinAt(point);
    },
  });
  listenForLongPress(map.getCanvasContainer(), longPress);
  map.on('movestart', () => longPress.cancel());
  map.on('contextmenu', (event) => {
    event.preventDefault();
    if (lastInputWasTouch || isOnPlaceDot(event.point)) return;
    dropPinAt(event.point);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !pin || event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest('.maplibregl-popup, input, textarea, select, dialog, [contenteditable="true"]')) return;
    removePin();
  });

  pinButton.hidden = false;
  pinButton.addEventListener('click', () => {
    showActions(false);
    const center = map.getCenter();
    const next = pinAt([center.lng, center.lat]);
    if (next) dropPin(next, pinButton);
  });

  const initialPinCode = pinHashCode(window.location.hash);
  if (initialPinCode !== undefined) showPinFromCode(initialPinCode, map.getCanvas(), { updateHistory: false });

  function popupContent(place: Place): { element: HTMLElement; cleanup?: () => void } {
    const { name, category, opening_hours, osm } = place.properties;
    const { label, color, darkColor, icon } = CATEGORIES[category];
    const root = document.createElement('div');
    root.className = 'place';
    root.tabIndex = -1;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `${name}, ${label}`);

    const title = document.createElement('h2');
    title.textContent = name;
    const tag = document.createElement('p');
    tag.className = 'place-category';
    tag.style.setProperty('--dot-light', color);
    tag.style.setProperty('--dot-dark', darkColor);

    const badge = document.createElement('span');
    badge.className = 'place-icon';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = categoryIconSvg(icon, 'currentColor', 12);
    tag.append(badge, label);
    root.append(title, tag);

    const list = placeEvents(place);
    if (list) root.append(list);

    const url = osmUrl(osm);
    if (url !== undefined) {
      const link = document.createElement('a');
      link.className = 'place-osm';
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'View on OpenStreetMap';
      root.append(link);
    }
    root.append(createPlaceActions(place));
    const timer = appendHours(root, opening_hours);
    root.append(createReportLink(place));

    return { element: root, cleanup: () => window.clearInterval(timer) };
  }
}

function renderLegend(compact: MediaQueryList): HTMLElement {
  const aside = document.createElement('aside');
  aside.className = 'legend-card';
  aside.setAttribute('aria-label', 'Map legend');

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'legend-toggle';
  toggle.textContent = 'Legend';

  const setOpen = (next: boolean): void => {
    toggle.setAttribute('aria-expanded', String(next));
    aside.dataset.open = String(next);
  };

  setOpen(!compact.matches);
  compact.addEventListener('change', () => setOpen(!compact.matches));

  toggle.addEventListener('click', () => {
    setOpen(aside.dataset.open !== 'true');
  });

  const list = document.createElement('ul');
  list.className = 'legend-list';
  for (const { label, color, darkColor } of Object.values(CATEGORIES)) {
    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.setProperty('--dot-light', color);
    swatch.style.setProperty('--dot-dark', darkColor);
    item.append(swatch, label);
    list.append(item);
  }
  aside.append(toggle, list);
  document.querySelector<HTMLElement>('.map-container')?.append(aside);
  return aside;
}