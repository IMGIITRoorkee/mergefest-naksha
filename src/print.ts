import type { StyleSpecification } from 'maplibre-gl';
import { plainBackground } from './basemap.ts';
import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import { drawWithFallback } from './print-fallback.ts';
import { createPrintPicker } from './print-picker.ts';
import { numberPlaces, numberSelectedPlaces, type NumberedGroup } from './print-index.ts';
import './print.css';

// The sheet's min-height in print.css (272mm), in CSS pixels.
const PAGE_HEIGHT = (272 * 96) / 25.4;

const NO_BACKGROUND = "The background map couldn't load, so this page only has the campus outline and the places.";

export function setUpPrint(button: HTMLButtonElement, places: Place[], style: StyleSpecification): void {
  let sheet = buildSheet(numberPlaces(places));
  document.body.append(sheet);
  paginate(sheet);

  function replaceSheet(groups: NumberedGroup[]): void {
    const next = buildSheet(groups);
    sheet.replaceWith(next);
    sheet = next;
    paginate(sheet);
  }
  let busy = false;

  async function printPage(ids: ReadonlySet<string>): Promise<void> {
    if (busy || !ids.size) return;
    busy = true;
    try {
      button.textContent = 'Preparing…';
      const { drawMap } = await import('./print-map.ts');
      const groups = numberSelectedPlaces(places, ids);
      replaceSheet(groups);
      const mapBox = sheet.querySelector<HTMLElement>('.print-map')!;
      const numbered = groups.flatMap((group) => group.places);
      const drawing = await drawWithFallback(
        // Measured for each try, as the note below makes the map a little shorter.
        (background) => drawMap(numbered, mapBox.clientWidth, mapBox.clientHeight, background),
        style,
        plainBackground(),
        () => {
          mapBox.before(element('p', 'print-no-background', NO_BACKGROUND));
          paginate(sheet);
        },
      );
      mapBox.replaceChildren(...drawing);
      button.textContent = 'Print';
      window.print();
    } catch (error) {
      console.error(error);
      button.textContent = 'Print failed, try again';
    } finally {
      busy = false;
    }
  }

  const openPicker = createPrintPicker(places, printPage);
  function choosePlaces(): void {
    if (!busy) openPicker();
  }
  button.addEventListener('click', choosePlaces);

  // The browser's own printing can't wait for map tiles, so Ctrl+P (⌘P on a Mac) does what the button does.
  window.addEventListener('keydown', (event) => {
    const isPrint = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (!isPrint || event.key.toLowerCase() !== 'p') return;
    event.preventDefault();
    choosePlaces();
  });

  // A tab can stay open for days, so the date is set again for every print.
  window.addEventListener('beforeprint', () => {
    sheet.querySelector('.print-footer')!.textContent = footerText();
  });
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

function buildSheet(groups: NumberedGroup[]): HTMLElement {
  const title = element('h2', 'print-title', 'Naksha · IIT Roorkee campus map');
  const map = element('div', 'print-map');
  // Replaced by the map. Seen only if someone uses the browser's menu to print before that.
  map.append(element('p', 'print-note', 'To get the map here, close this and press the Print button.'));

  const index = element('div', 'print-index');
  for (const group of groups) {
    const items = group.places.map(({ number, place }) => element('p', '', `${number}. ${place.properties.name}`));
    // Keeps a heading from being left alone at the bottom of a column.
    const start = element('div', 'print-keep');
    start.append(element('h3', '', CATEGORIES[group.category].label), items[0]!);
    index.append(start, ...items.slice(1));
  }

  const footer = element('p', 'print-footer', footerText());

  const sheet = element('div', 'print-sheet');
  sheet.append(title, map, index, footer);
  return sheet;
}