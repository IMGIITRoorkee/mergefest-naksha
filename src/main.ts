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
import { CAMPUS_BOUNDS, CAMPUS_CENTER } from './campus.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import type { PlaceCollection } from './places.ts';
import {
  BASEMAP_TIMEOUT,
  BasemapLoader,
  ensurePlaceLayers,
  FALLBACK_STYLE,
  fallbackPlaceNames,
  supportsWebGL2,
} from './map-fallback.ts';

// OpenFreeMap serves OpenStreetMap as vector tiles, free and without an API key.
const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

const places = JSON.parse(placesText) as PlaceCollection;

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

// Let people pan a little past the campus edge, but not off to another city.
const MARGIN = 0.01;
const b = CAMPUS_BOUNDS;
const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  document.querySelector<HTMLElement>('#no-webgl')!.hidden = false;
  fallbackPlaceNames(places).forEach((name) => {
    const item = document.createElement('li');
    item.textContent = name;
    placesList.append(item);
  });
} else {
const map = new MapLibreMap({
  container: 'map',
  style: FALLBACK_STYLE,
  center: CAMPUS_CENTER,
  zoom: 15.5,
  minZoom: 14,
  maxBounds: [
    [b.west - MARGIN, b.south - MARGIN],
    [b.east + MARGIN, b.north + MARGIN],
  ],
});

map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

// Colour each dot by its category: ["match", category, "academic", "#1b435e", ..., fallback]
const categoryColor = [
  'match',
  ['get', 'category'],
  ...Object.entries(CATEGORIES).flatMap(([key, { color }]) => [key, color]),
  '#555555',
] as unknown as ExpressionSpecification;

function addPlaces() {
  const layers: LayerSpecification[] = [{
    id: 'places',
    type: 'circle',
    source: 'places',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10],
      'circle-color': categoryColor,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#ffffff',
    },
  }];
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
      'text-color': '#1f2a33',
      'text-halo-color': '#ffffff',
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
let usingRemoteStyle = false;
function syncFallbackLabels() {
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
  addPlaces();
  syncFallbackLabels();
});

const retryButton = document.querySelector<HTMLButtonElement>('#try-again')!;
const basemapLoader = new BasemapLoader({
  async fetchStyle(signal) {
    const response = await fetch(BASEMAP_STYLE, { signal });
    if (!response.ok) throw new Error(`Style request failed: ${response.status}`);
    return response.json();
  },
  applyStyle(style) {
    usingRemoteStyle = true;
    return new Promise<void>((resolve, reject) => {
      const onLoad = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        map.off('style.load', onLoad);
        reject(new Error('Background style application timed out'));
      }, BASEMAP_TIMEOUT);
      map.once('style.load', onLoad);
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
  const feature = event.features?.[0];
  if (!feature || feature.geometry.type !== 'Point') return;
  new Popup({ offset: 12, maxWidth: '260px' })
    .setLngLat(feature.geometry.coordinates as [number, number])
    .setDOMContent(popupContent(feature))
    .addTo(map);
});

map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

function popupContent(feature: MapGeoJSONFeature): HTMLElement {
  const { name, category } = feature.properties as { name: string; category: string };
  const info = isCategory(category) ? CATEGORIES[category] : { label: category, color: '#555555' };

  const root = document.createElement('div');
  root.className = 'place';

  const title = document.createElement('h2');
  title.textContent = name;

  const tag = document.createElement('p');
  tag.className = 'place-category';
  tag.style.setProperty('--dot', info.color);
  tag.textContent = info.label;

  root.append(title, tag);
  return root;
}
}
