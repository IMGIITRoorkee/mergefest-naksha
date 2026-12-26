// The QR cards page (cards.html). It is separate from the map, so nothing here slows the map down.
import placesText from '../data/places.geojson?raw';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { cardPng, cardsPdf, cardsZip } from './card-files.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import { drawCard, waitForDevanagariFont } from './draw-card.ts';
import { pinFromHash } from './dropped-pin.ts';
import { displayPlaceName, readLanguage, saveLanguage, type Language } from './i18n.ts';
import { LIST_HASH_PREFIX, listLinkProblem, resolveListLink } from './list-link.ts';
import { registerOfflineSw } from './offline.ts';
import { showPinCard } from './pin-qr-card.ts';
import { resolvePlaceId } from './place-ids.ts';
import { resolveSavedSelection } from './place-link.ts';
import type { Place, PlaceCollection } from './places.ts';
import {
  bulkDownloadState, cardListNoticeText, filterCardPlaces, partitionCardListIds, placeCard, type Card,
} from './qr-card.ts';
import { openNamedPlaceLists } from './saved-places.ts';
import './cards.css';

/** Pixels per millimetre for the cards shown on the page. Smaller than the downloads, to save memory on phones. */
const PREVIEW_SCALE = 8;

const places = (JSON.parse(placesText) as PlaceCollection).features.sort((a, b) =>
  a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' }),
);
const activePlaceIds = new Set(places.map((place) => place.properties.id));
const resolvePlace = (id: string) => resolvePlaceId(id, activePlaceIds, retiredPlaceIds);
const resolveListedId = (id: string) => resolveSavedSelection(id, places, resolvePlace);
const namedLists = openNamedPlaceLists(resolveListedId);

const list = document.querySelector<HTMLUListElement>('#cards')!;
const search = document.querySelector<HTMLInputElement>('#card-search')!;
const categorySelect = document.querySelector<HTMLSelectElement>('#card-category')!;
const listField = document.querySelector<HTMLElement>('#card-list-field')!;
const listSelect = document.querySelector<HTMLSelectElement>('#card-list')!;
const listBanner = document.querySelector<HTMLElement>('#card-list-banner')!;
const listText = document.querySelector<HTMLElement>('#card-list-text')!;
const listClear = document.querySelector<HTMLButtonElement>('#card-list-clear')!;
const langToggle = document.querySelector<HTMLButtonElement>('#lang-toggle')!;
const count = document.querySelector<HTMLElement>('#card-count')!;
const status = document.querySelector<HTMLElement>('#download-status')!;
const allPng = document.querySelector<HTMLButtonElement>('#all-png')!;
const allPdf = document.querySelector<HTMLButtonElement>('#all-pdf')!;

for (const [key, { label }] of Object.entries(CATEGORIES)) {
  const option = document.createElement('option');
  option.value = key;
  option.textContent = label;
  categorySelect.append(option);
}

let currentLang: Language = readLanguage();
let visiblePlaces: Place[] = [];
let activeListIds: Set<string> | undefined;
let busy = false;
let renderToken = 0;

function hasListHash(): boolean {
  return window.location.hash.replace(/^#/, '').trim().startsWith(LIST_HASH_PREFIX);
}

function clearListHash(): void {
  if (hasListHash()) history.replaceState(null, '', window.location.pathname + window.location.search);
}

function setListBanner(message: string | undefined): void {
  if (!message) {
    listText.textContent = '';
    listBanner.hidden = true;
    return;
  }
  listText.textContent = message;
  listBanner.hidden = false;
}

function refreshSavedListOptions(selectedId = listSelect.value): void {
  const saved = namedLists.all();
  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = 'All places';
  listSelect.replaceChildren(
    defaultOption,
    ...saved.map((entry) => {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.name;
      return option;
    }),
  );
  listField.hidden = saved.length === 0;
  listSelect.value = saved.some((entry) => entry.id === selectedId) ? selectedId : '';
}

function applyListFromHash(): boolean {
  const link = resolveListLink(window.location.hash, resolveListedId);
  if (!link) return false;
  listSelect.value = '';
  if (!link.list) {
    activeListIds = undefined;
    setListBanner(listLinkProblem(undefined));
    return true;
  }
  const partitioned = partitionCardListIds(link.list.placeIds, places, resolvePlace);
  const skipped = link.list.skipped + partitioned.skipped;
  activeListIds = new Set(partitioned.placeIds);
  setListBanner(
    cardListNoticeText({
      name: link.list.name,
      cardCount: partitioned.placeIds.length,
      omittedBuildings: partitioned.omittedBuildings,
      skipped,
    }),
  );
  return true;
}

function applySavedList(listId: string): void {
  if (!listId) {
    activeListIds = undefined;
    setListBanner(undefined);
    return;
  }
  const selected = namedLists.all().find((entry) => entry.id === listId);
  if (!selected) {
    activeListIds = undefined;
    setListBanner(undefined);
    listSelect.value = '';
    return;
  }
  clearListHash();
  const partitioned = partitionCardListIds(selected.placeIds, places, resolvePlace);
  activeListIds = new Set(partitioned.placeIds);
  setListBanner(
    cardListNoticeText({
      name: selected.name,
      cardCount: partitioned.placeIds.length,
      omittedBuildings: partitioned.omittedBuildings,
      skipped: partitioned.skipped,
    }),
  );
}

function cardFor(place: Place, lang: Language): Card {
  return placeCard(place, displayPlaceName(place, lang));
}

function syncLanguageUi(lang: Language, persist = false): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  langToggle.textContent = lang === 'hi' ? 'English' : 'हिन्दी';
  langToggle.setAttribute('aria-label', lang === 'hi' ? 'Switch language to English' : 'भाषा हिन्दी में बदलें');
  if (persist) saveLanguage(lang);
}

function makeCardCanvas(card: Card): HTMLCanvasElement {
  const canvas = drawCard(card, PREVIEW_SCALE);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `QR card for ${card.name}`);
  return canvas;
}

export type Download = typeof download;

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

interface CardItem {
  item: HTMLLIElement;
  canvas: HTMLCanvasElement;
  pngButton: HTMLButtonElement;
  pdfButton: HTMLButtonElement;
}

const items = new Map<string, CardItem>();
// A pin's link (cards.html#pin=…) shows that pin's card, without drawing one for every place.
const pin = pinFromHash(location.hash);
for (const place of pin ? [] : places) {
  const { id } = place.properties;
  const displayName = displayPlaceName(place, currentLang);
  const item = document.createElement('li');
  const canvas =
    currentLang === 'hi'
      ? document.createElement('canvas')
      : makeCardCanvas(cardFor(place, currentLang));
  if (currentLang === 'hi') {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `QR card for ${displayName}`);
  }
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const pngButton = downloadButton('PNG', `PNG of the card for ${displayName}`, () => {
    const lang = currentLang;
    void download(`naksha-${id}.png`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardPng(cardFor(place, lang));
    });
  });
  const pdfButton = downloadButton('PDF', `PDF of the card for ${displayName}`, () => {
    const lang = currentLang;
    void download(`naksha-${id}.pdf`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardsPdf([cardFor(place, lang)]);
    });
  });
  actions.append(pngButton, pdfButton);
  item.append(canvas, actions);
  items.set(id, { item, canvas, pngButton, pdfButton });
  list.append(item);
}

async function renderCards(lang: Language): Promise<void> {
  const token = ++renderToken;
  if (lang === 'hi') await waitForDevanagariFont();
  if (token !== renderToken) return;
  for (const place of places) {
    const entry = items.get(place.properties.id)!;
    const card = cardFor(place, lang);
    const nextCanvas = makeCardCanvas(card);
    entry.canvas.replaceWith(nextCanvas);
    entry.canvas = nextCanvas;
    entry.pngButton.setAttribute('aria-label', `PNG of the card for ${card.name}`);
    entry.pdfButton.setAttribute('aria-label', `PDF of the card for ${card.name}`);
  }
}

function showMatches(): void {
  const category = isCategory(categorySelect.value) ? categorySelect.value : '';
  visiblePlaces = filterCardPlaces(places, search.value, category, activeListIds);
  const matches = new Set(visiblePlaces);
  for (const place of places) items.get(place.properties.id)!.item.hidden = !matches.has(place);
  count.textContent = visiblePlaces.length === 1 ? '1 card' : `${visiblePlaces.length} cards`;
  const bulk = bulkDownloadState(visiblePlaces.length, places.length);
  allPng.textContent = bulk.pngLabel;
  allPdf.textContent = bulk.pdfLabel;
  allPng.disabled = bulk.disabled;
  allPdf.disabled = bulk.disabled;
}

search.addEventListener('input', showMatches);
categorySelect.addEventListener('change', showMatches);
listSelect.addEventListener('change', () => {
  applySavedList(listSelect.value);
  showMatches();
});
listClear.addEventListener('click', () => {
  listSelect.value = '';
  clearListHash();
  applySavedList('');
  showMatches();
});
window.addEventListener('hashchange', () => {
  if (pin || pinFromHash(location.hash)) {
    location.reload();
    return;
  }
  if (!applyListFromHash()) {
    if (!listSelect.value) {
      activeListIds = undefined;
      setListBanner(undefined);
    }
  }
  showMatches();
});
window.addEventListener('storage', () => {
  if (pin) return;
  const currentId = listSelect.value;
  refreshSavedListOptions(currentId);
  if (!hasListHash() && currentId) {
    applySavedList(listSelect.value);
    showMatches();
  }
});
langToggle.addEventListener('click', () => {
  const next: Language = currentLang === 'en' ? 'hi' : 'en';
  syncLanguageUi(next, true);
  void renderCards(next);
});
allPng.addEventListener('click', () => {
  if (visiblePlaces.length === 0) return;
  const batch = [...visiblePlaces];
  const lang = currentLang;
  void download('naksha-cards.zip', async () => {
    if (lang === 'hi') await waitForDevanagariFont();
    return cardsZip(batch.map((place) => cardFor(place, lang)));
  });
});
allPdf.addEventListener('click', () => {
  if (visiblePlaces.length === 0) return;
  const batch = [...visiblePlaces];
  const lang = currentLang;
  void download('naksha-cards.pdf', async () => {
    if (lang === 'hi') await waitForDevanagariFont();
    return cardsPdf(batch.map((place) => cardFor(place, lang)));
  });
});

if (pin) {
  showPinCard(pin, download, PREVIEW_SCALE);
} else {
  syncLanguageUi(currentLang);
  refreshSavedListOptions();
  applyListFromHash();
  showMatches();
  if (currentLang === 'hi') void renderCards('hi');
}

registerOfflineSw();
