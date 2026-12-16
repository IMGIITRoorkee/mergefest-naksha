import {
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import placesText from '../data/places.geojson?raw';
import { highlightBuilding } from './building-highlight.ts';
import { CAMPUS_BOUNDS, CAMPUS_CENTER } from './campus.ts';
import { CATEGORIES } from './categories.ts';
import { moveMap } from './move-map.ts';
import { osmUrl } from './osm.ts';
import { setUpPlaceList } from './place-list.ts';
import type { Place, PlaceCollection } from './places.ts';
import { ResetNorthControl } from './reset-north-control.ts';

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
const b = CAMPUS_BOUNDS;

const map = new MapLibreMap({
  container: 'map',
  style: isDark ? DARK_STYLE : LIGHT_STYLE,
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

map.addControl(new ResetNorthControl(), 'bottom-right');
renderLegend();


// Colour each dot by its category: ["match", category, "academic", "#1b435e", ..., fallback]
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

function loadCategoryIcons(): void {
  const stroke = isDark ? '#0c0c0c' : '#ffffff';
  for (const [key, { icon }] of Object.entries(CATEGORIES)) {
    const id = `icon-${key}`;
    const img = new Image(48, 48);
    img.onload = () => {
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, img, { pixelRatio: 3 });
    };
    img.onerror = () => {
      // Places still render as plain dots if an icon fails to load.
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(categoryIconSvg(icon, stroke, 48))}`;
  }
}

function addPlaces(): void {
  if (map.getSource('places')) return;
  loadCategoryIcons();
  map.addSource('places', { type: 'geojson', data: places });

  map.addLayer({
    id: 'places',
    type: 'circle',
    source: 'places',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 5, 18, 10],
      'circle-color': categoryColor(isDark),
      'circle-stroke-width': 2,
      'circle-stroke-color': isDark ? '#14181d' : '#ffffff',
    },
  });

  map.addLayer({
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
      'text-color': isDark ? '#e6edf3' : '#1f2a33',
      'text-halo-color': isDark ? '#0c0c0c' : '#ffffff',
      'text-halo-width': 1.5,
    },
  });
}

map.on('style.load', addPlaces);

darkQuery.addEventListener('change', (event) => {
  isDark = event.matches;
  map.setStyle(isDark ? DARK_STYLE : LIGHT_STYLE);
});

map.on('click', 'places', (event) => {
  const id = event.features?.[0]?.properties.id;
  const place = places.features.find((p) => p.properties.id === id);
  if (place) openPopup(place, map.getCanvas());
});

map.on('mouseenter', 'places', () => (map.getCanvas().style.cursor = 'pointer'));
map.on('mouseleave', 'places', () => (map.getCanvas().style.cursor = ''));

const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;
setUpPlaceList(listButton, listDialog, places.features, (place) => {
  cancelMove?.();
  openedPopup?.remove();
  // VoiceOver doesn't move its outline along with the map, so wait for the map to stop before
  // opening the popup and focusing it.
  cancelMove = moveMap(
    map,
    { center: place.geometry.coordinates, zoom: Math.max(map.getZoom(), 17) },
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => openPopup(place, listButton),
  );
});

let openedPopup: Popup | undefined;
let cancelMove: (() => void) | undefined;

/** Opens a place's popup and moves focus into it. Closing it moves focus to `returnFocusTo`. */
function openPopup(place: Place, returnFocusTo: HTMLElement): void {
  openedPopup?.remove();

  const content = popupContent(place);
  // MapLibre would focus the close button, and a screen reader would then skip the place itself.
  const popup = new Popup({ offset: 12, maxWidth: '260px', focusAfterOpen: false })
    .setLngLat(place.geometry.coordinates)
    .setDOMContent(content)
    .addTo(map);
  openedPopup = popup;

  popup.getElement().addEventListener('keydown', (event) => {
    if (event.key === 'Escape') popup.remove();
  });
  popup.on('close', () => {
    // Focus falls back to the body if it was in the popup. If it's elsewhere, leave it there.
    if (document.activeElement === document.body) returnFocusTo.focus();
  });
  // Outlines the building now, and clears that outline when this popup closes.
  popup.on('close', highlightBuilding(map, place.geometry.coordinates));

  // The popup can start off screen, and scrolling to it would push the map out of place.
  content.focus({ preventScroll: true });
}

function popupContent(place: Place): HTMLElement {
  const { name, category, osm } = place.properties;
  const { label, color, darkColor, icon } = CATEGORIES[category];

  const root = document.createElement('div');
  root.className = 'place';
  // Focusing a labelled group makes screen readers announce the label.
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

  return root;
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
  const titleCard = document.querySelector<HTMLElement>('.title-card');

  const setOpen = (next: boolean): void => {
    toggle.setAttribute('aria-expanded', String(next));
    aside.dataset.open = String(next);
  };

  const syncLayout = (): void => {
    setOpen(!narrowQuery.matches);
    if (narrowQuery.matches && titleCard) {
      aside.style.top = `${titleCard.offsetTop + titleCard.offsetHeight + 8}px`;
    } else {
      aside.style.top = '';
    }
  };

  syncLayout();
  narrowQuery.addEventListener('change', syncLayout);
  window.addEventListener('resize', () => {
    if (narrowQuery.matches && titleCard) {
      aside.style.top = `${titleCard.offsetTop + titleCard.offsetHeight + 8}px`;
    }
  });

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


