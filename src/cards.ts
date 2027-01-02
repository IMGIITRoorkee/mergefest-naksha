// The QR cards page (cards.html). It is separate from the map, so nothing here slows the map down.
import placesText from '../data/places.geojson?raw';
import retiredPlaceIds from '../data/retired-place-ids.json';
import { cardPng, cardsPdf, cardsZip } from './card-files.ts';
import { CATEGORIES, isCategory, type Category } from './categories.ts';
import { drawCard, waitForDevanagariFont } from './draw-card.ts';
import { pinFromHash } from './dropped-pin.ts';
import { canDraw } from './hindi-font.ts';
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
import { put, say, useText, type Line } from './text.ts';
import { en } from './text-en.ts';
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

for (const key of Object.keys(CATEGORIES) as Category[]) {
  const option = document.createElement('option');
  option.value = key;
  say(option, (text) => text.category(key));
  categorySelect.append(option);
}

const noFont = document.querySelector<HTMLElement>('#cards-no-font')!;

let currentLang: Language = 'en';
let wantedLang: Language = readLanguage();
/** Whether the status line says that the Hindi couldn't load. */
let saysHindiFailed = false;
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

function setListBanner(message: Line | undefined): void {
  say(listText, message ?? (() => ''));
  listBanner.hidden = !message;
}

function refreshSavedListOptions(selectedId = listSelect.value): void {
  const saved = namedLists.all();
  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  say(defaultOption, (text) => text.allPlaces);
  listSelect.replaceChildren(
    defaultOption,
    ...saved.map((entry) => {
      const option = document.createElement('option');
      option.value = entry.id;
      put(option, entry.name);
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
  const notice = {
    name: link.list.name,
    cardCount: partitioned.placeIds.length,
    omittedBuildings: partitioned.omittedBuildings,
    skipped,
  };
  setListBanner((text) => cardListNoticeText(notice, text));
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
  const notice = {
    name: selected.name,
    cardCount: partitioned.placeIds.length,
    omittedBuildings: partitioned.omittedBuildings,
    skipped: partitioned.skipped,
  };
  setListBanner((text) => cardListNoticeText(notice, text));
}

/** The name on a place's card, which is in Hindi only if this device can draw it. */
function nameOnCard(place: Place, lang: Language): string {
  return displayPlaceName(place, canDraw(lang) ? lang : 'en');
}

function cardFor(place: Place, lang: Language): Card {
  return placeCard(place, nameOnCard(place, lang));
}

/** Changes the words on the page and the names on the cards. The Hindi loads on first use. */
async function setLanguage(lang: Language): Promise<void> {
  wantedLang = lang;
  let next = en;
  if (lang === 'hi') {
    try {
      next = (await import('./text-hi.ts')).hi;
    } catch {
      if (wantedLang !== lang) return;
      wantedLang = currentLang;
      saysHindiFailed = true;
      say(status, (text) => text.hindiFailed);
      return redrawCards(currentLang);
    }
  }
  if (wantedLang !== lang) return;
  if (saysHindiFailed) put(status, '');
  saysHindiFailed = false;
  currentLang = lang;
  document.documentElement.lang = lang;
  useText(next);
  noFont.textContent = canDraw(lang) ? '' : en.noHindiFont;
  noFont.hidden = canDraw(lang);
  redrawCards(lang);
}

function makeCardCanvas(card: Card, place: Place): HTMLCanvasElement {
  return nameCanvas(drawCard(card, PREVIEW_SCALE), place);
}

function nameCanvas(canvas: HTMLCanvasElement, place: Place): HTMLCanvasElement {
  canvas.setAttribute('role', 'img');
  return say(canvas, (text) => text.cardFor(nameOnCard(place, text.lang)), 'aria-label');
}

export type Download = typeof download;

/** Makes a file and saves it. Only one at a time, so a double click doesn't make it twice. */
async function download(name: string, make: () => Blob | Promise<Blob>): Promise<void> {
  if (busy) return;
  busy = true;
  saysHindiFailed = false;
  say(status, (text) => text.makingFile(name));
  // Lets the message appear before drawing keeps the page busy.
  await new Promise((resolve) => setTimeout(resolve, 50));
  try {
    const url = URL.createObjectURL(await make());
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    say(status, (text) => text.fileReady(name));
  } catch (error) {
    console.error(error);
    say(status, (text) => text.fileFailed(name));
  } finally {
    busy = false;
  }
}

function downloadButton(name: string, label: Line, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  put(button, name);
  say(button, label, 'aria-label');
  button.addEventListener('click', onClick);
  return button;
}

interface CardItem {
  item: HTMLLIElement;
  canvas: HTMLCanvasElement;
}

const items = new Map<string, CardItem>();
// A pin's link (cards.html#pin=…) shows that pin's card, without drawing one for every place.
const pin = pinFromHash(location.hash);
for (const place of pin ? [] : places) {
  const { id } = place.properties;
  const item = document.createElement('li');
  // In Hindi the cards are drawn once the Hindi is here.
  const canvas = wantedLang === 'hi' ? nameCanvas(document.createElement('canvas'), place) : makeCardCanvas(cardFor(place, 'en'), place);
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const pngButton = downloadButton('PNG', (text) => text.pngFor(nameOnCard(place, text.lang)), () => {
    const lang = currentLang;
    void download(`naksha-${id}.png`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardPng(cardFor(place, lang));
    });
  });
  const pdfButton = downloadButton('PDF', (text) => text.pdfFor(nameOnCard(place, text.lang)), () => {
    const lang = currentLang;
    void download(`naksha-${id}.pdf`, async () => {
      if (lang === 'hi') await waitForDevanagariFont();
      return cardsPdf([cardFor(place, lang)]);
    });
  });
  actions.append(pngButton, pdfButton);
  item.append(canvas, actions);
  items.set(id, { item, canvas });
  list.append(item);
}

async function renderCards(lang: Language): Promise<void> {
  const token = ++renderToken;
  if (lang === 'hi') await waitForDevanagariFont();
  if (token !== renderToken) return;
  for (const place of places) {
    const entry = items.get(place.properties.id)!;
    const nextCanvas = makeCardCanvas(cardFor(place, lang), place);
    entry.canvas.replaceWith(nextCanvas);
    entry.canvas = nextCanvas;
  }
}

function showMatches(): void {
  const category = isCategory(categorySelect.value) ? categorySelect.value : '';
  visiblePlaces = filterCardPlaces(places, search.value, category, activeListIds);
  const matches = new Set(visiblePlaces);
  for (const place of places) items.get(place.properties.id)!.item.hidden = !matches.has(place);
  const shown = visiblePlaces.length;
  say(count, (text) => text.cardCount(shown));
  const bulk = bulkDownloadState(shown, places.length);
  say(allPng, (text) => bulkDownloadState(shown, places.length, text).pngLabel);
  say(allPdf, (text) => bulkDownloadState(shown, places.length, text).pdfLabel);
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
  void setLanguage(next).then(() => {
    if (currentLang === next) saveLanguage(next);
  });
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

say(langToggle, (text) => text.otherLanguage);
say(langToggle, (text) => text.switchLanguage, 'aria-label');
let redrawCards: (lang: Language) => void = (lang) => void renderCards(lang);
if (pin) {
  redrawCards = showPinCard(pin, download, PREVIEW_SCALE);
} else {
  refreshSavedListOptions();
  applyListFromHash();
  showMatches();
}
if (wantedLang === 'hi') void setLanguage('hi');

registerOfflineSw();
