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
import { basemap } from './basemap.ts';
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
import { moveMap } from './move-map.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { setUpPlaceList } from './place-list.ts';
import { setUpPlaceSearch } from './place-search.ts';
import type { Place, PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import { BASEMAP_TIMEOUT, BasemapLoader, ensurePlaceLayers, FALLBACK_STYLE } from './map-fallback.ts';

setWorkerUrl(workerUrl);

export interface MapAppContext {
  places: PlaceCollection;
  rankedPlaces: PlaceCollection;
  events: CampusEvent[];
  previewDay: string | null;
  mapRoot: URL;
  placeRefs: string[];
  titleCard: HTMLElement;
  status: HTMLDivElement;
  listButton: HTMLButtonElement;
  listDialog: HTMLDialogElement;
  searchInput: HTMLInputElement;
  searchResults: HTMLUListElement;
  searchStatus: HTMLParagraphElement;
  positionBelowTitleCard: () => void;
  getIsDark: () => boolean;
  setOnThemeChange: (cb: () => void) => void;
  onReady: () => void;
}

export function startMapApp(ctx: MapAppContext): void {
  const {
    places,
    rankedPlaces,
    events,
    previewDay,
    mapRoot,
    placeRefs,
    titleCard,
    status,
    listButton,
    listDialog,
    searchInput,
    searchResults,
    searchStatus,
    positionBelowTitleCard,
    getIsDark,
    setOnThemeChange,
    onReady,
  } = ctx;

  let isDark = getIsDark();
  let eventsByPlace = new Map<string, CampusEvent[]>();
  let eventTimer: ReturnType<typeof setTimeout> | undefined;

  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: CAMPUS_CENTER,
    zoom: 15.5,
    minZoom: 14,
    maxBounds: MAP_BOUNDS,
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new ResetNorthControl(), 'bottom-right');
  renderLegend();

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
    const stroke = isDark ? '#0c0c0c' : '#ffffff';
    for (const [key, { icon }] of Object.entries(CATEGORIES)) {
      const id = `icon-${key}`;
      const image = new Image(48, 48);
      image.onload = () => {
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, image, { pixelRatio: 3 });
      };
      image.onerror = () => {};
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke))}`;
    }
  }

  function addPlaces(): void {
    if (map.getSource('places')) return;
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
          'text-variable-anchor': ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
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
      map.setPaintProperty('background', 'background-color', isDark ? '#1b222a' : '#e9e6df');
    }
    addPlaces();
    syncFallbackLabels();
  });

  const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
  const basemapLoader = new BasemapLoader({
    async fetchStyle() {
      return basemap(mapRoot, isDark, places.features);
    },
    applyStyle(style) {
      usingRemoteStyle = true;
      return new Promise<void>((resolve, reject) => {
        const onLoad = () => {
          if (!usingRemoteStyle || !map.getSource('openmaptiles')) return;
          map.off('idle', onLoad);
          clearTimeout(timer);
          const hasData = ['road', 'building', 'path', 'gate', 'landcover', 'poi'].some(
            (sourceLayer) => map.querySourceFeatures('openmaptiles', { sourceLayer }).length > 0,
          );
          if (hasData) resolve();
          else reject(new Error('No campus tiles loaded'));
        };
        const timer = setTimeout(() => {
          map.off('idle', onLoad);
          reject(new Error('Background style application timed out'));
        }, BASEMAP_TIMEOUT);
        map.on('idle', onLoad);
        try {
          map.setStyle(style, { diff: false });
        } catch (error) {
          clearTimeout(timer);
          map.off('idle', onLoad);
          reject(error);
        }
      });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        map.setStyle(FALLBACK_STYLE, { diff: false });
      }
    },
    setError(visible) {
      positionBelowTitleCard();
      status.hidden = !visible;
    },
    setBusy(busy) {
      retryButton.disabled = busy;
    },
  });
  retryButton.addEventListener('click', () => void basemapLoader.load());

  map.on('click', 'places', (event) => {
    const id = event.features?.[0]?.properties.id;
    const place = places.features.find((candidate) => candidate.properties.id === id);
    if (place) openPopup(place, map.getCanvas());
  });
  map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

  let openedPopup: Popup | undefined;
  let openedPlace: Place | undefined;
  let cancelMove: (() => void) | undefined;
  function selectPlace(place: Place, returnFocusTo: HTMLElement): void {
    cancelMove?.();
    openedPopup?.remove();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      () => openPopup(place, returnFocusTo),
    );
  }
  setUpPlaceList(listButton, listDialog, places.features, (place) => selectPlace(place, listButton));

  let lastInputWasTouch = false;
  document.addEventListener('pointerdown', (event) => {
    lastInputWasTouch = event.pointerType === 'touch';
  }, { capture: true });
  document.addEventListener('keydown', () => {
    lastInputWasTouch = false;
  }, { capture: true });
  setUpPlaceSearch(searchInput, searchResults, searchStatus, places.features, (place) =>
    selectPlace(place, searchInput),
  );

  setOnThemeChange(() => {
    isDark = getIsDark();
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
    void basemapLoader.load();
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
    return eventList(here, heading, previewDay ? null : Date.now());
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
    listButton.after(note);
  }

  const GAP = 8;

  function popupShift(popup: Popup): [number, number] {
    const box = popup.getElement().getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const covers = [titleCard, ...map.getContainer().querySelectorAll<HTMLElement>('.maplibregl-ctrl')]
      .map((element) => element.getBoundingClientRect())
      .filter((c) => c.width && c.height);
    const xs = [0, GAP - box.left, width - GAP - box.right, ...covers.flatMap((c) => [c.right + GAP - box.left, c.left - GAP - box.right])];
    const ys = [0, GAP - box.top, height - GAP - box.bottom, ...covers.flatMap((c) => [c.bottom + GAP - box.top, c.top - GAP - box.bottom])];
    let best: [number, number] | undefined;
    for (const x of xs) {
      for (const y of ys) {
        const left = box.left + x;
        const right = box.right + x;
        const top = box.top + y;
        const bottom = box.bottom + y;
        if (left < GAP - 1 || right > width - GAP + 1 || top < GAP - 1 || bottom > height - GAP + 1) continue;
        if (covers.some((c) => right > c.left && left < c.right && bottom > c.top && top < c.bottom)) continue;
        if (!best || Math.abs(x) + Math.abs(y) < Math.abs(best[0]) + Math.abs(best[1])) best = [x, y];
      }
    }
    return best ?? [0, 0];
  }

  function keepPopupClear(popup: Popup): void {
    const top = Math.ceil(titleCard.getBoundingClientRect().bottom) + GAP;
    popup.setPadding({ top, bottom: 0, left: 0, right: 0 });
    const from = map.getCenter();
    const card = titleCard.getBoundingClientRect();
    const dot = map.project(popup.getLngLat());
    if (dot.x < card.right + GAP && dot.y < top) map.panBy([0, dot.y - top], { duration: 0 });
    for (let step = 0; step < 6; step++) {
      const [x, y] = popupShift(popup);
      if (Math.abs(x) < 1 && Math.abs(y) < 1) break;
      map.panBy([-x, -y], { duration: 0 });
      popup.setLngLat(popup.getLngLat());
    }
    const to = map.getCenter();
    if (from.lng === to.lng && from.lat === to.lat) return;
    map.jumpTo({ center: from });
    map.easeTo({ center: to, duration: 300 });
  }

  function openPopup(place: Place, returnFocusTo: HTMLElement): void {
    openedPopup?.remove();
    const { element: content, cleanup } = popupContent(place);
    const popup = new Popup({ offset: 12, maxWidth: '260px', focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;
    openedPlace = place;
    keepPopupClear(popup);
    const onResize = () => keepPopupClear(popup);
    map.on('resize', onResize);
    popup.on('close', () => map.off('resize', onResize));
    popup.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') popup.remove();
    });
    popup.on('close', () => {
      cleanup?.();
      if (document.activeElement !== document.body) return;
      const target = lastInputWasTouch && returnFocusTo === searchInput ? map.getCanvas() : returnFocusTo;
      target.focus();
    });
    if (usingRemoteStyle && map.getSource('openmaptiles')) {
      popup.on('close', highlightBuilding(map, place.geometry.coordinates));
    }
    content.focus({ preventScroll: true });
  }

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
    const schedule = opening_hours ? parseOpeningHours(opening_hours) : null;
    if (!schedule) return { element: root };
    const hours = document.createElement('p');
    hours.className = 'place-hours';
    const updateStatus = () => {
      const status = getOpeningStatus(schedule, new Date());
      hours.textContent = status.text;
      hours.dataset.state = status.isOpen ? 'open' : 'closed';
    };
    updateStatus();
    root.append(hours);
    const intervalId = window.setInterval(updateStatus, 15_000);
    return { element: root, cleanup: () => window.clearInterval(intervalId) };
  }

  function renderLegend(): void {
    const aside = document.createElement('aside');
    aside.className = 'legend-card';
    aside.setAttribute('aria-label', 'Map legend');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'legend-toggle';
    toggle.textContent = 'Legend';
    const narrowQuery = window.matchMedia('(max-width: 640px)');
    const setOpen = (next: boolean): void => {
      toggle.setAttribute('aria-expanded', String(next));
      aside.dataset.open = String(next);
    };
    const positionLegend = (): void => {
      aside.style.top = narrowQuery.matches
        ? `${titleCard.offsetTop + titleCard.offsetHeight + 8}px`
        : '';
    };
    const syncLayout = (): void => {
      setOpen(!narrowQuery.matches);
      positionLegend();
    };
    syncLayout();
    narrowQuery.addEventListener('change', syncLayout);
    window.addEventListener('resize', positionLegend);
    new ResizeObserver(positionLegend).observe(titleCard);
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
  }
}
