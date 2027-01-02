import type { ListedBuilding, ListedPlace, Place } from './places.ts';
import { createPrintPicker } from './print-picker.ts';
import { numberPlaces, numberSelectedPlaces, type NumberedGroup, type NumberedPlace } from './print-index.ts';
import { canDraw } from './hindi-font.ts';
import { say, type Line } from './text.ts';
import { en, type Text } from './text-en.ts';

// The sheet's min-height in print.css (272mm), in CSS pixels.
const PAGE_HEIGHT = (272 * 96) / 25.4;

/** The page prints in the language on screen, or in English where the device can't draw Hindi. */
const printed = (text: Text): Text => (canDraw(text.lang) ? text : en);

type DrawPrintMap = (
  places: NumberedPlace[],
  box: HTMLElement,
  showOutline: () => void,
) => Promise<Element[]>;

export function setUpPrint(
  button: HTMLButtonElement,
  places: Place[],
  drawMap: DrawPrintMap,
  placeLabel: (place: ListedPlace) => string = (place) => place.properties.name,
  getFilteredIds?: () => ReadonlySet<string> | undefined,
): (ids: ReadonlySet<string>, opener?: HTMLElement, buildings?: ListedBuilding[], note?: Line) => void {
  let sheet = buildSheet(numberPlaces(places), placeLabel);
  document.body.append(sheet);
  paginate(sheet);

  function replaceSheet(groups: NumberedGroup[]): void {
    const next = buildSheet(groups, placeLabel);
    sheet.replaceWith(next);
    sheet = next;
    paginate(sheet);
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
      const mapBox = sheet.querySelector<HTMLElement>('.print-map')!;
      const numbered = groups.flatMap((group) => group.places);
      const drawing = await drawMap(numbered, mapBox, () => {
        mapBox.before(element('p', 'print-no-background', (text) => text.printNoBackground));
        paginate(sheet);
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
  function choosePlaces(opener?: HTMLElement, ids?: ReadonlySet<string>, extra: ListedBuilding[] = [], note?: Line): void {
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

  // A tab can stay open for days, so the date is set again for every print. Hindi can need more room than English.
  window.addEventListener('beforeprint', () => {
    say(sheet.querySelector<HTMLElement>('.print-footer')!, (text) => footerText(printed(text)));
    paginate(sheet);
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

function footerText(text: Text): string {
  return `${text.mapDataCredit} · ${text.longDate(Date.now())} · ${location.origin}${location.pathname}`;
}

/** An element of the printed page, with a line in the language it prints in. */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, line?: Line): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (line) say(node, (text) => line(printed(text)));
  return node;
}

function buildSheet(groups: NumberedGroup[], placeLabel: (place: ListedPlace) => string): HTMLElement {
  const title = element('h2', 'print-title', (text) => text.mapTitle);
  const noFont = element('p', 'print-no-font');
  say(noFont, (text) => (canDraw(text.lang) ? '' : en.noHindiFont));
  const map = element('div', 'print-map');
  // Replaced by the map. Seen only if someone uses the browser's menu to print before that.
  map.append(element('p', 'print-note', (text) => text.printFromButton));

  const index = element('div', 'print-index');
  for (const group of groups) {
    const items = group.places.map(({ number, place }) => {
      const item = element('p', '');
      say(item, (text) => `${number}. ${canDraw(text.lang) ? placeLabel(place) : place.properties.name}`);
      return item;
    });
    // Keeps a heading from being left alone at the bottom of a column.
    const start = element('div', 'print-keep');
    start.append(element('h3', '', group.label), items[0]!);
    index.append(start, ...items.slice(1));
  }

  const sheet = element('div', 'print-sheet');
  sheet.append(title, noFont, map, index, element('p', 'print-footer', footerText));
  return sheet;
}
