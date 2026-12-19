import {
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
import { eventList } from './event-list.ts';
import {
  eventsOnDay,
  eventsToShow,
  formatDay,
  groupByPlace,
  nextChange,
  type CampusEvent,
} from './events.ts';
import {
  BasemapLoader,
  checkTileAvailability,
  ensurePlaceLayers,
  FALLBACK_STYLE,
} from './map-fallback.ts';
import { moveMap } from './move-map.ts';
import { osmUrl } from './osm.ts';
import { clearedPlaceUrl, formatPlaceHash, parsePlaceId } from './place-link.ts';
import { setUpPlaceList } from './place-list.ts';
import { setUpPlaceSearch } from './place-search.ts';
import type { Place, PlaceCollection } from './places.ts';
import { fitPopupWidth, fullPopupShift, popupShift, POPUP_WIDTH } from './popup-placement.ts';
import { setUpPrint } from './print.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import { createShareControl } from './share-place.ts';

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

export interface MapAppOptions {
  places: PlaceCollection;
  rankedPlaces: PlaceCollection;
  events: CampusEvent[];
  previewDay: string | null;
  mapRoot: URL;
  initialId: string | undefined;
  initialPlace: Place | undefined;
  findPlace: (id: string | undefined) => Place | undefined;
  mapTools: HTMLElement;
  titleCard: HTMLElement;
  moreButton: HTMLButtonElement;
  titlePanel: HTMLElement;
  compact: MediaQueryList;
  status: HTMLDivElement;
  listButton: HTMLButtonElement;
  listDialog: HTMLDialogElement;
  placeNotice: HTMLElement;
  printButton: HTMLButtonElement;
  searchInput: HTMLInputElement;
  searchClear: HTMLButtonElement;
  searchResults: HTMLUListElement;
  searchStatus: HTMLParagraphElement;
  showActions: (open: boolean) => void;
  showPlaceNotFound: (id: string) => void;
  hidePlaceNotFound: () => void;
  prefersReducedMotion: () => boolean;
  positionBelowTitleCard: () => void;
  appendHours: (root: HTMLElement, raw?: string) => number | undefined;
  createReportLink: (place: Place) => HTMLAnchorElement;
  getIsDark: () => boolean;
  setOnThemeChange: (cb: () => void) => void;
  onReady: () => void;
}

export function startMapApp({
  places,
  rankedPlaces,
  events,
  previewDay,
  mapRoot,
  initialId,
  initialPlace,
  findPlace,
  mapTools,
  titleCard,
  moreButton,
  titlePanel,
  compact,
  status,
  listButton,
  listDialog,
  printButton,
  searchInput,
  searchClear,
  searchResults,
  searchStatus,
  showActions,
  showPlaceNotFound,
  hidePlaceNotFound,
  prefersReducedMotion,
  appendHours,
  createReportLink,
  getIsDark,
  setOnThemeChange,
  onReady,
}: MapAppOptions): void {
  // What's on, by place id. refreshEvents() keeps it up to date.
  let eventsByPlace = new Map<string, CampusEvent[]>();
  let eventTimer: ReturnType<typeof setTimeout> | undefined;

  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: initialPlace ? initialPlace.geometry.coordinates : CAMPUS_CENTER,
    zoom: initialPlace ? 17 : 15.5,
    minZoom: 14,
    maxBounds: MAP_BOUNDS,
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new ResetNorthControl(), 'bottom-right');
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
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, image, { pixelRatio: 3 });
      };
      image.onerror = () => {
        // Places still render as plain dots if an icon fails to load.
      };
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke))}`;
    }
  }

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
  function syncFallbackLabels(): void {
    labels.forEach((label) => {
      if (usingRemoteStyle) label.remove();
      else label.addTo(map);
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
    syncFallbackLabels();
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
      // The tile requests have already proved the service is available. Do
      // not wait for a render frame (which can pause in a background tab).
      // The style.load listener installs the places when MapLibre is ready.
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
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  let openedPopup: Popup | undefined;
  // The place whose popup is open, so refreshEvents() can update its list.
  let openedPlace: Place | undefined;
  let cancelMove: (() => void) | undefined;
  let suppressCloseHistory = false;
  let lastHandledHash = window.location.hash;

  function closePopupWithoutHistory(): void {
    const previous = openedPopup;
    if (!previous) return;
    suppressCloseHistory = true;
    previous.remove();
    suppressCloseHistory = false;
  }

  function selectPlace(place: Place, returnFocusTo: HTMLElement): void {
    showActions(false);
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
  addButton.hidden = false;
  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      const { openPlaceEditor } = await import('./place-editor.ts');
      cancelMove?.();
      openedPopup?.remove();
      mapTools.hidden = true;
      openPlaceEditor(map, places.features, () => {
        mapTools.hidden = false;
        showActions(true);
        addButton.focus();
      });
    } catch {
      mapTools.hidden = false;
      addButton.textContent = 'Retry loading place editor';
    } finally {
      addButton.disabled = false;
    }
  });

  let lastInputWasTouch = false;
  // Track input before the popup handles a tap or Escape.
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

  setUpPlaceSearch(searchInput, searchClear, searchResults, searchStatus, places.features, (place) =>
    selectPlace(place, searchInput),
  );

  // Repaint the existing style instead of replacing the vector source on every theme change.
  function updateBasemapTheme(): void {
    for (const layer of basemap(mapRoot, getIsDark(), places.features).layers) {
      if (!map.getLayer(layer.id) || !('paint' in layer) || !layer.paint) continue;
      for (const [name, value] of Object.entries(layer.paint)) {
        map.setPaintProperty(layer.id, name as Parameters<MapLibreMap['setPaintProperty']>[1], value);
      }
    }
  }

  setOnThemeChange(() => {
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

  /** The places that have something on. */
  function eventPlaces(): PlaceCollection {
    return { ...places, features: places.features.filter((place) => eventsByPlace.has(place.properties.id)) };
  }

  /** Works out what's on, redraws the rings and waits for the next time that changes. */
  function refreshEvents(): void {
    const now = Date.now();
    const shown = previewDay ? eventsOnDay(events, previewDay) : eventsToShow(events, now);
    eventsByPlace = groupByPlace(shown);
    map.getSource<GeoJSONSource>('event-places')?.setData(eventPlaces());
    if (openedPopup?.isOpen() && openedPlace) refreshPopupEvents(openedPopup, openedPlace);

    clearTimeout(eventTimer);
    // A preview shows a whole day, so it never changes.
    if (!previewDay) eventTimer = setTimeout(refreshEvents, nextChange(events, now) - now);
  }

  /** Swaps the list in an open popup for an up-to-date one, so ended events go and "On now" moves on. */
  function refreshPopupEvents(popup: Popup, place: Place): void {
    const root = popup.getElement().querySelector<HTMLElement>('.place');
    if (!root) return;
    const old = root.querySelector('.place-events');
    const fresh = placeEvents(place);
    // Removing a focused link would send focus to the page, so keep it in the popup.
    const hadFocus = old?.contains(document.activeElement) ?? false;
    if (old && fresh) old.replaceWith(fresh);
    else if (old) old.remove();
    else if (fresh) root.querySelector('.place-category')?.after(fresh);
    if (hadFocus) root.focus({ preventScroll: true });
    keepPopupClear(popup);
  }

  /** What's on at a place today, or on the previewed day. Nothing when nothing is on there. */
  function placeEvents(place: Place): HTMLElement | undefined {
    const here = eventsByPlace.get(place.properties.id);
    if (!here) return undefined;
    const heading = previewDay ? formatDay(previewDay) : 'Today';
    return eventList(here, heading, previewDay ? null : Date.now());
  }

  refreshEvents();

  // Timers are paused while a laptop sleeps, so check again when the page comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshEvents();
  });

  // Says which day is being previewed, with a way back to today.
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

  /** How far the popup must move to be on screen and clear of the map overlays. */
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
      .filter((c) => c.width && c.height); // skips hidden ones, like the north button
    return fullOnly
      ? fullPopupShift(box, covers, { width, height }, GAP)
      : popupShift(box, essential, covers, { width, height }, GAP);
  }

  /** Moves the map just enough to show the whole popup. */
  function keepPopupClear(popup: Popup): void {
    // An already clear full-width popup needs no camera or anchor adjustment.
    // A narrower popup must recheck the normal width when the overlays change.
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

    // The popup can flip to another side of its dot as the map moves, so measure again after each step.
    const from = map.getCenter();

    // Bring the dot out from under the card too.
    const dot = map.project(popup.getLngLat());
    if (dot.x < card.right + GAP && dot.y < top) map.panBy([0, dot.y - top], { duration: 0 });
    for (let step = 0; step < 6; step++) {
      const shift = measurePopupShift(popup);
      if (!shift) break;
      const [x, y] = shift;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break;
      map.panBy([-x, -y], { duration: 0 });
      // MapLibre redraws the popup later, so place it now, or the next step measures where it was.
      popup.setLngLat(popup.getLngLat());
    }

    // Go back and glide there, so the move is easy to follow.
    const to = map.getCenter();
    if (from.lng === to.lng && from.lat === to.lat) return;
    map.jumpTo({ center: from });
    map.easeTo({ center: to, duration: 300 });
  }

  function openPopup(
    place: Place,
    returnFocusTo: HTMLElement,
    { updateHistory = true }: { updateHistory?: boolean } = {},
  ): void {
    hidePlaceNotFound();
    closePopupWithoutHistory();

    if (updateHistory) {
      const nextHash = formatPlaceHash(place.properties.id);
      if (window.location.hash !== nextHash) {
        history.pushState(null, '', nextHash);
        lastHandledHash = window.location.hash;
      }
    }

    const { element: content, cleanup } = popupContent(place);
    // MapLibre would focus the close button, skipping the place details for screen readers.
    const popup = new Popup({ offset: 12, maxWidth: `${POPUP_WIDTH}px`, focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;
    openedPlace = place;

    keepPopupClear(popup);
    // Opening the legend or changing the title card can move either overlay
    // without a map resize. Recheck after their new layout has been applied.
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
    // The local fallback style has no building tiles to highlight; wait for it if still loading.
    let clearHighlight: (() => void) | undefined;
    const startHighlight = (): void => {
      if (clearHighlight || openedPopup !== popup || !usingRemoteStyle || !map.getSource('openmaptiles')) return;
      map.off('idle', startHighlight);
    const showEntrances = entranceMarkers(map, popup, content, onResize);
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
          lastHandledHash = window.location.hash;
        }
      }
      // Focus falls back to body when popup content was focused.
      if (document.activeElement !== document.body) return;
      // Refocusing the search input after a tap can cover the map with the on-screen keyboard.
      const target = lastInputWasTouch && returnFocusTo === searchInput ? map.getCanvas() : returnFocusTo;
      if (target === listButton && titlePanel.hidden) moreButton.focus();
      else target.focus();
    });
    // Scrolling to an off-screen popup would move the map, so focus without scrolling.
    content.focus({ preventScroll: true });
  }

  if (initialPlace) {
    openPopup(initialPlace, map.getCanvas(), { updateHistory: false });
  } else if (initialId !== undefined) {
    showPlaceNotFound(initialId);
  }

  function syncFromLocation(): void {
    if (window.location.hash === lastHandledHash) return;
    lastHandledHash = window.location.hash;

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
    root.append(createShareControl(place));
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
    item.className = 'legend-item';
    item.style.setProperty('--dot-light', color);
    item.style.setProperty('--dot-dark', darkColor);
    item.textContent = label;
    list.append(item);
  }

  aside.append(toggle, list);
  document.body.append(aside);
  return aside;
}
