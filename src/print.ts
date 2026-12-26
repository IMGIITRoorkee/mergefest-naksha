import type { ListedBuilding, ListedPlace, Place } from './places.ts';
import { createPrintPicker } from './print-picker.ts';
import { numberPlaces, numberSelectedPlaces, type NumberedGroup, type NumberedPlace } from './print-index.ts';
import { put, say } from './text.ts';

// The sheet's min-height in print.css (272mm), in CSS pixels.
const PAGE_HEIGHT = (272 * 96) / 25.4;

const NO_BACKGROUND = "The background map couldn't load, so this page only has the campus outline and the places.";

type DrawPrintMap = (
  places: NumberedPlace[],
  box: HTMLElement,
  showOutline: () => void,
) => Promise<Element[]>;

interface SheetState {
  element: HTMLElement;
  refreshLabels: () => void;
}

export function setUpPrint(
  button: HTMLButtonElement,
  places: Place[],
  drawMap: DrawPrintMap,
  placeLabel: (place: ListedPlace) => string = (place) => place.properties.name,
  getFilteredIds?: () => ReadonlySet<string> | undefined,
): (ids: ReadonlySet<string>, opener?: HTMLElement, buildings?: ListedBuilding[], note?: string) => void {
  let sheet = buildSheet(numberPlaces(places), placeLabel);
  document.body.append(sheet.element);
  paginate(sheet.element);

  function replaceSheet(groups: NumberedGroup[]): void {
    const next = buildSheet(groups, placeLabel);
    sheet.element.replaceWith(next.element);
    sheet = next;
    paginate(sheet.element);
  }
  let busy = false;
  let buildings: ListedBuilding[] = [];

  async function printPage(ids: ReadonlySet<string>): Promise<void> {
    if (busy || !ids.size) return;
    busy = true;
    try {
      say(button, (text) => text.preparing);
      const groups = numberSelectedPlaces([...places, ...buildings], ids);
      replaceSheet(groups);
      const mapBox = sheet.element.querySelector<HTMLElement>('.print-map')!;
      const numbered = groups.flatMap((group) => group.places);
      const drawing = await drawMap(numbered, mapBox, () => {
        mapBox.before(element('p', 'print-no-background', NO_BACKGROUND));
        paginate(sheet.element);
      });
      mapBox.replaceChildren(...drawing);
      say(button, (text) => text.print);
      window.print();
    } catch (error) {
      console.error(error);
      say(button, (text) => text.printFailed);
    } finally {
      busy = false;
    }
  }

  const openPicker = createPrintPicker(places, printPage, placeLabel, getFilteredIds);
  function choosePlaces(opener?: HTMLElement, ids?: ReadonlySet<string>, extra: ListedBuilding[] = [], note = ''): void {
    if (busy) return;
    buildings = extra;
    // Some browsers don't focus a button on click. The modal restores the
    // previously focused element when it closes.
    opener?.focus();
    openPicker(ids, buildings, note);
  }
  button.addEventListener('click', () => choosePlaces(button));

  // The browser's own printing can't wait for map tiles, so Ctrl+P (⌘P on a Mac) does what the button does.
  window.addEventListener('keydown', (event) => {
    const isPrint = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (!isPrint || event.key.toLowerCase() !== 'p') return;
    event.preventDefault();
    choosePlaces();
  });

  // A tab can stay open for days, so the date is set again for every print.
  window.addEventListener('beforeprint', () => {
    sheet.refreshLabels();
    paginate(sheet.element);
    sheet.element.querySelector('.print-footer')!.textContent = footerText();
  });

  return (ids, opener, extra, note) => choosePlaces(opener, ids, extra, note);
}

// Measure every new index. A smaller selection may fit on one page again.
function paginate(sheet: HTMLElement): void {
  if (sheet.offsetHeight > PAGE_HEIGHT + 1) {
    sheet.classList.add('two-pages');
    // Keep the credit with the map when the index moves to its own page.
    sheet.append(sheet.querySelector('.print-index')!);
  }
}

function footerText(): string {
  const today = new Date().toLocaleDateString('en-GB', { dateStyle: 'long' });
  return `Map data © OpenStreetMap contributors · ${today} · ${location.origin}${location.pathname}`;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function buildSheet(groups: NumberedGroup[], placeLabel: (place: ListedPlace) => string): SheetState {
  const title = element('h2', 'print-title', 'Naksha · IIT Roorkee campus map');
  const map = element('div', 'print-map');
  // Replaced by the map. Seen only if someone uses the browser's menu to print before that.
  map.append(element('p', 'print-note', 'To get the map here, close this and press the Print button.'));

  const rows: { number: number; place: ListedPlace; el: HTMLParagraphElement }[] = [];
  const index = element('div', 'print-index');
  for (const group of groups) {
    const items = group.places.map(({ number, place }) => {
      const el = element('p', '');
      put(el, `${number}. ${placeLabel(place)}`);
      rows.push({ number, place, el });
      return el;
    });
    // Keeps a heading from being left alone at the bottom of a column.
    const start = element('div', 'print-keep');
    start.append(element('h3', '', group.label), items[0]!);
    index.append(start, ...items.slice(1));
  }

  const footer = element('p', 'print-footer', footerText());

  const sheet = element('div', 'print-sheet');
  sheet.lang = 'en';
  sheet.append(title, map, index, footer);
  return {
    element: sheet,
    refreshLabels() {
      for (const { number, place, el } of rows) {
        put(el, `${number}. ${placeLabel(place)}`);
      }
    },
  };
}
