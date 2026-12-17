import './style.css';
import eventsText from '../data/events.json?raw';
import placesText from '../data/places.geojson?raw';
import { CATEGORIES } from './categories.ts';
import { previewDayFrom, type CampusEvent } from './events.ts';
import { fallbackPlaceNames, supportsWebGL2 } from './map-fallback.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import { osmUrl } from './osm.ts';
import { setUpPlaceSearch } from './place-search.ts';
import { rankPlaces, type Place, type PlaceCollection } from './places.ts';

const stressModules = import.meta.glob('../data/stress-places.geojson', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const useStress = new URLSearchParams(window.location.search).has('stress');
const stressText = stressModules['../data/stress-places.geojson'];
const rawPlacesText = useStress && stressText ? stressText : placesText;

const places = JSON.parse(rawPlacesText) as PlaceCollection;
const rankedPlaces = rankPlaces(places);
const events = JSON.parse(eventsText) as CampusEvent[];
const previewDay = previewDayFrom(location.search);

const mapRoot = new URL(import.meta.env.VITE_MAP_BASE || import.meta.env.BASE_URL + 'map/', location.href);
const placeRefs = places.features.map((p) => p.properties.osm).filter((ref) => ref !== undefined);

const mapElement = document.querySelector<HTMLDivElement>('#map')!;
const mapLoading = document.querySelector<HTMLDivElement>('#map-loading')!;
const loadError = document.querySelector<HTMLDivElement>('#map-load-error')!;
const retryLoadButton = document.querySelector<HTMLButtonElement>('#retry-map-load')!;
const titleCard = document.querySelector<HTMLElement>('.title-card')!;
const status = document.querySelector<HTMLDivElement>('#map-status')!;
const noWebgl = document.querySelector<HTMLElement>('#no-webgl')!;
const placesList = document.querySelector<HTMLUListElement>('#places-list')!;
const placeDetails = document.querySelector<HTMLDivElement>('#no-webgl-place-details')!;
const listButton = document.querySelector<HTMLButtonElement>('#place-list-button')!;
const listDialog = document.querySelector<HTMLDialogElement>('#place-list')!;
const searchInput = document.querySelector<HTMLInputElement>('#place-search')!;
const searchResults = document.querySelector<HTMLUListElement>('#place-search-results')!;
const searchStatus = document.querySelector<HTMLParagraphElement>('#place-search-status')!;

function positionBelowTitleCard(): void {
  const top = `${titleCard.getBoundingClientRect().bottom + 8}px`;
  status.style.top = top;
  loadError.style.top = top;
  noWebgl.style.top = top;
  noWebgl.style.maxHeight = `calc(100dvh - ${top} - 8px)`;
}

const titleObserver = new ResizeObserver(positionBelowTitleCard);
titleObserver.observe(titleCard);
window.addEventListener('resize', positionBelowTitleCard);
positionBelowTitleCard();

if (!supportsWebGL2(() => document.createElement('canvas'))) {
  mapElement.hidden = true;
  mapLoading.hidden = true;
  listButton.hidden = true;
  noWebgl.hidden = false;
  positionBelowTitleCard();

  fallbackPlaceNames(places).forEach((name, index) => {
    const place = places.features[index]!;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => showPlaceDetails(place));
    const item = document.createElement('li');
    item.append(button);
    placesList.append(item);
  });
  setUpPlaceSearch(searchInput, searchResults, searchStatus, places.features, showPlaceDetails);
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

let fallbackHoursTimer: number | undefined;

function showPlaceDetails(place: Place): void {
  const { label } = CATEGORIES[place.properties.category];
  placeDetails.replaceChildren();
  if (fallbackHoursTimer !== undefined) {
    window.clearInterval(fallbackHoursTimer);
    fallbackHoursTimer = undefined;
  }
  const title = document.createElement('h2');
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
  const openingHours = place.properties.opening_hours;
  const schedule = openingHours ? parseOpeningHours(openingHours) : null;
  if (schedule) {
    const hours = document.createElement('p');
    hours.className = 'place-hours';
    const updateStatus = () => {
      const status = getOpeningStatus(schedule, new Date());
      hours.textContent = status.text;
      hours.dataset.state = status.isOpen ? 'open' : 'closed';
    };
    updateStatus();
    placeDetails.append(hours);
    fallbackHoursTimer = window.setInterval(updateStatus, 15_000);
  }
  placeDetails.hidden = false;
}
