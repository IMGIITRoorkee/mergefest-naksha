// The QR cards page (cards.html). It is separate from the map, so nothing here slows the map down.
import placesText from '../data/places.geojson?raw';
import { cardPng, cardsPdf, cardsZip } from './card-files.ts';
import { drawCard } from './draw-card.ts';
import { registerOfflineSw } from './offline.ts';
import type { PlaceCollection } from './places.ts';
import { CARDS_PER_PAGE } from './qr-card.ts';
import { findPlaces } from './search.ts';
import './cards.css';

/** Pixels per millimetre for the cards shown on the page. Smaller than the downloads, to save memory on phones. */
const PREVIEW_SCALE = 8;

const places = (JSON.parse(placesText) as PlaceCollection).features.sort((a, b) =>
  a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' }),
);

const list = document.querySelector<HTMLUListElement>('#cards')!;
const search = document.querySelector<HTMLInputElement>('#card-search')!;
const count = document.querySelector<HTMLElement>('#card-count')!;
const status = document.querySelector<HTMLElement>('#download-status')!;
const allPng = document.querySelector<HTMLButtonElement>('#all-png')!;
const allPdf = document.querySelector<HTMLButtonElement>('#all-pdf')!;

let busy = false;

/** Makes a file and saves it. Only one at a time, so a double click doesn't make it twice. */
async function download(name: string, make: () => Blob | Promise<Blob>): Promise<void> {
  if (busy) return;
  busy = true;
  status.textContent = `Making ${name}…`;
  // Lets the message appear before drawing keeps the page busy.
  await new Promise((resolve) => setTimeout(resolve, 50));
  try {
    const url = URL.createObjectURL(await make());
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    status.textContent = `${name} is ready.`;
  } catch (error) {
    console.error(error);
    status.textContent = `Couldn't make ${name}. Check your connection and try again.`;
  } finally {
    busy = false;
  }
}

function downloadButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

const items = new Map<string, HTMLLIElement>();
for (const place of places) {
  const { id, name } = place.properties;
  const item = document.createElement('li');
  const card = drawCard(place, PREVIEW_SCALE);
  card.setAttribute('role', 'img');
  card.setAttribute('aria-label', `QR card for ${name}`);
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    downloadButton('PNG', `PNG of the card for ${name}`, () => void download(`naksha-${id}.png`, () => cardPng(place))),
    downloadButton('PDF', `PDF of the card for ${name}`, () => void download(`naksha-${id}.pdf`, () => cardsPdf([place]))),
  );
  item.append(card, actions);
  items.set(id, item);
  list.append(item);
}

function showMatches(): void {
  const query = search.value.trim();
  const matches = query ? new Set(findPlaces(places, query)) : new Set(places);
  for (const place of places) items.get(place.properties.id)!.hidden = !matches.has(place);
  count.textContent = matches.size === 1 ? '1 card' : `${matches.size} cards`;
}

search.addEventListener('input', showMatches);
allPng.addEventListener('click', () => void download('naksha-cards.zip', () => cardsZip(places)));
allPdf.addEventListener('click', () => void download('naksha-cards.pdf', () => cardsPdf(places)));

const pages = Math.ceil(places.length / CARDS_PER_PAGE);
allPng.textContent = `All ${places.length} as PNG (zip)`;
allPdf.textContent = `All ${places.length} as PDF (${pages} A4 ${pages === 1 ? 'page' : 'pages'})`;
showMatches();

registerOfflineSw();
