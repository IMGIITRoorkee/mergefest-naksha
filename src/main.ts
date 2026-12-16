import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSourceSpecification,
  type LayerSpecification,
  type MapGeoJSONFeature,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import placesText from '../data/places.geojson?raw';
import { highlightBuilding } from './building-highlight.ts';
import { CAMPUS_BOUNDS, CAMPUS_CENTER } from './campus.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import { moveMap } from './move-map.ts';
import { setUpPlaceList } from './place-list.ts';
import type { Place, PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';
import {
  BASEMAP_TIMEOUT,
  BasemapLoader,
  ensurePlaceLayers,
  FALLBACK_STYLE,
  fallbackPlaceNames,
  supportsWebGL2,
} from './map-fallback.ts';

// OpenFreeMap serves OpenStreetMap as vector tiles, free and without an API key.
const LIGHT_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
let isDark = darkQuery.matches;
const places = JSON.parse(placesText) as PlaceCollection;

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

// Let people pan a little past the campus edge, but not off to another city.
const MARGIN = 0.01;
const bounds = CAMPUS_BOUNDS;
const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  document.querySelector<HTMLElement>('#no-webgl')!.hidden = false;
  fallbackPlaceNames(places).forEach((name) => {
    const item = document.createElement('li');
    item.textContent = name;
    placesList.append(item);
  });
  setUpPlaceList(listButton, listDialog, places.features, () => {});
} else {
  const map = new MapLibreMap({
    container: 'map',
    style: FALLBACK_STYLE,
    center: CAMPUS_CENTER,
    zoom: 15.5,
    minZoom: 14,
    maxBounds: [
      [bounds.west - MARGIN, bounds.south - MARGIN],
      [bounds.east + MARGIN, bounds.north + MARGIN],
    ],
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.addControl(new ResetNorthControl(), 'bottom-right');

  function categoryColor(dark: boolean): ExpressionSpecification {
    return [
      'match',
      ['get', 'category'],
      ...Object.entries(CATEGORIES).flatMap(([key, entry]) => [key, dark ? entry.darkColor : entry.color]),
      dark ? '#a0aab4' : '#555555',
    ] as unknown as ExpressionSpecification;
  }

  let usingRemoteStyle = false;
  function addPlaces(): void {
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
    ];
    if (usingRemoteStyle) layers.push({
        id: 'place-labels',
        type: 'symbol',
        source: 'places',
        minzoom: 15,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 9,
        },
        paint: {
          'text-color': isDark ? '#e6edf3' : '#1f2a33',
          'text-halo-color': isDark ? '#0c0c0c' : '#ffffff',
          'text-halo-width': 1.5,
        },
    });

    ensurePlaceLayers(
      () => Boolean(map.getSource('places')),
      (source) => map.addSource('places', source),
      (id) => Boolean(map.getLayer(id)),
      (layer) => map.addLayer(layer),
      { type: 'geojson', data: places } satisfies GeoJSONSourceSpecification,
      layers,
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
    async fetchStyle(signal) {
      const response = await fetch(isDark ? DARK_STYLE : LIGHT_STYLE, { signal });
      if (!response.ok) throw new Error(`Style request failed: ${response.status}`);
      return response.json();
    },
    applyStyle(style) {
      usingRemoteStyle = true;
      return new Promise<void>((resolve, reject) => {
        const onLoad = () => {
          if (!usingRemoteStyle || !map.isStyleLoaded()) return;
          map.off('style.load', onLoad);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          map.off('style.load', onLoad);
          reject(new Error('Background style application timed out'));
        }, BASEMAP_TIMEOUT);
        map.on('style.load', onLoad);
        try {
          map.setStyle(style);
        } catch (error) {
          clearTimeout(timer);
          map.off('style.load', onLoad);
          reject(error);
        }
      });
    },
    restoreFallback() {
      if (usingRemoteStyle) {
        usingRemoteStyle = false;
        map.setStyle(FALLBACK_STYLE);
      }
    },
    setError(visible) {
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
  let cancelMove: (() => void) | undefined;
  setUpPlaceList(listButton, listDialog, places.features, (place) => {
    cancelMove?.();
    openedPopup?.remove();
    cancelMove = moveMap(
      map,
      { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      () => openPopup(place, listButton),
    );
  });

  darkQuery.addEventListener('change', (event) => {
    isDark = event.matches;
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
    void basemapLoader.load();
  });

  function openPopup(place: Place, returnFocusTo: HTMLElement): void {
    openedPopup?.remove();
    const content = popupContent(place);
    const popup = new Popup({ offset: 12, maxWidth: '260px', focusAfterOpen: false })
      .setLngLat(place.geometry.coordinates)
      .setDOMContent(content)
      .addTo(map);
    openedPopup = popup;

    popup.getElement().addEventListener('keydown', (event) => {
      if (event.key === 'Escape') popup.remove();
    });
    popup.on('close', () => {
      if (document.activeElement === document.body) returnFocusTo.focus();
    });
    if (usingRemoteStyle && map.getSource('openmaptiles')) {
      popup.on('close', highlightBuilding(map, place.geometry.coordinates));
    }
    content.focus({ preventScroll: true });
  }

  function popupContent(place: Place): HTMLElement {
    const { name, category } = place.properties;
    const { label, color, darkColor } = CATEGORIES[category];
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
    tag.textContent = label;
    root.append(title, tag);
    return root;
  }
}
