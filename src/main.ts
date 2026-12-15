import {
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type MapGeoJSONFeature,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import placesText from '../data/places.geojson?raw';
import { highlightBuilding } from './building-highlight.ts';
import { CAMPUS_BOUNDS, CAMPUS_CENTER } from './campus.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import type { PlaceCollection } from './places.ts';

// OpenFreeMap serves OpenStreetMap as vector tiles, free and without an API key.
const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

const places = JSON.parse(placesText) as PlaceCollection;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;

// MapLibre looks for its worker next to its own file, which isn't where Vite puts it.
setWorkerUrl(workerUrl);

// Let people pan a little past the campus edge, but not off to another city.
const MARGIN = 0.01;
const b = CAMPUS_BOUNDS;

const map = new MapLibreMap({
  container: 'map',
  style: BASEMAP_STYLE,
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

map.on('load', () => {
  map.addSource('places', { type: 'geojson', data: places });

  map.addLayer({
    id: 'places',
    type: 'circle',
    source: 'places',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10],
      'circle-color': categoryColor,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#ffffff',
    },
  });

  map.addLayer({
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
});

map.on('click', 'places', (event) => {
  const feature = event.features?.[0];
  if (!feature || feature.geometry.type !== 'Point') return;
  const card = titleCard.getBoundingClientRect();
  const popup = new Popup({
    offset: 12,
    maxWidth: '260px',
    padding: { top: Math.ceil(card.bottom) + 8, bottom: 0, left: 0, right: 0 },
  })
    .setLngLat(feature.geometry.coordinates as [number, number])
    .setDOMContent(popupContent(feature))
    .addTo(map);
  popup.on('close', highlightBuilding(map, feature.geometry.coordinates as [number, number]));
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