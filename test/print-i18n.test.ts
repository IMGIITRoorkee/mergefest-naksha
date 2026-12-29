import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { displayPlaceName, placeLabelTextField, type Language } from '../src/i18n.ts';
import type { PlaceCollection } from '../src/places.ts';
import { setUpPrint } from '../src/print.ts';
import { useText } from '../src/text.ts';
import { en } from '../src/text-en.ts';
import { hi } from '../src/text-hi.ts';

class FakeText {
  data: string;
  constructor(data: string) {
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
}

class FakeElement {
  tagName: string;
  className = '';
  type = '';
  value = '';
  checked = false;
  indeterminate = false;
  disabled = false;
  open = false;
  scrollTop = 0;
  offsetHeight = 100;
  dataset: Record<string, string> = {};
  style = { setProperty() {} };
  children: (FakeElement | FakeText)[] = [];
  parentElement: FakeElement | null = null;
  listeners = new Map<string, ((event: { target?: unknown; preventDefault?: () => void }) => void)[]>();
  private ownText = '';

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  get textContent(): string {
    if (this.ownText) return this.ownText;
    return this.children.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    this.ownText = v;
    this.children = [];
  }

  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const item = typeof node === 'string' ? new FakeText(node) : node;
      if (item instanceof FakeElement) item.parentElement = this;
      this.children.push(item);
    }
  }

  prepend(...nodes: (FakeElement | FakeText)[]): void {
    for (const node of nodes) if (node instanceof FakeElement) node.parentElement = this;
    this.children.unshift(...nodes);
  }

  replaceChildren(...nodes: (FakeElement | FakeText)[]): void {
    this.children = [];
    this.append(...nodes);
  }

  replaceWith(next: FakeElement): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx !== -1) {
      next.parentElement = this.parentElement;
      this.parentElement.children[idx] = next;
    }
  }

  addEventListener(type: string, fn: (event: { target?: unknown; preventDefault?: () => void }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: { target?: unknown; preventDefault?: () => void } = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
    this.parentElement?.dispatch(type, event);
  }

  click(): void {
    this.dispatch('click', { target: this });
  }

  setAttribute(): void {}
  focus(): void {}
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }

  // A device with a Hindi font draws क्ष narrower than its two letters.
  getContext() {
    return { measureText: (text: string) => ({ width: text === 'क्ष' ? 10 : 20 }) };
  }

  private matches(selector: string): boolean {
    if (selector === '*') return true;
    if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toLowerCase();
  }

  querySelector<T extends FakeElement = FakeElement>(selector: string): T | null {
    return (this.querySelectorAll<T>(selector)[0] ?? null);
  }

  querySelectorAll<T extends FakeElement = FakeElement>(selector: string): T[] {
    const parts = selector.trim().split(/\s+/);
    const out: T[] = [];
    const walk = (el: FakeElement, depth: number) => {
      for (const child of el.children) {
        if (!(child instanceof FakeElement)) continue;
        if (child.matches(parts[depth]!)) {
          if (depth === parts.length - 1) out.push(child as T);
          else walk(child, depth + 1);
        }
        walk(child, depth);
      }
    };
    walk(this, 0);
    return out;
  }
}

const allPlaces = (JSON.parse(fs.readFileSync('data/places.geojson', 'utf8')) as PlaceCollection).features;
const subset = [
  allPlaces.find((p) => p.properties.id === 'convocation-hall')!,
  allPlaces.find((p) => p.properties.id === 'central-library')!,
  allPlaces.find((p) => p.properties.id === 'electrical-engineering')!,
  allPlaces.find((p) => p.properties.id === 'cafe-coffee-day')!,
];

describe('Hindi place names on map labels and Print UI', () => {
  it('uses coalesce(name_hi, name) for map dot labels in Hindi and keeps it across style reloads', () => {
    assert.deepEqual(placeLabelTextField('en'), ['get', 'name']);
    assert.deepEqual(placeLabelTextField('hi'), ['coalesce', ['get', 'name_hi'], ['get', 'name']]);

    const mainSource = fs.readFileSync('src/main.ts', 'utf8');
    assert.match(mainSource, /'text-field':\s*placeLabelTextField\(currentLang\)/);
    assert.match(mainSource, /setLayoutProperty\('place-labels',\s*'text-field',\s*placeLabelTextField\(currentLang\)\)/);
  });

  it('updates Print picker options and printed index sheet between Hindi and English with English fallback', async () => {
    const body = new FakeElement('body');
    const dialog = new FakeElement('dialog');
    const allCheckbox = new FakeElement('input');
    const printOptions = new FakeElement('div');
    printOptions.className = 'print-options';
    const output = new FakeElement('output');
    const closeBtn = new FakeElement('button');
    const confirmBtn = new FakeElement('button');
    confirmBtn.className = 'print-confirm';
    dialog.append(allCheckbox, printOptions, output, closeBtn, confirmBtn);
    body.append(dialog);

    const winListeners = new Map<string, (() => void)[]>();
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevLocation = globalThis.location;
    globalThis.location = { origin: 'https://naksha.test', pathname: '/' } as unknown as Location;

    globalThis.window = {
      addEventListener(type: string, fn: () => void) {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
      },
      print() {},
    } as unknown as Window & typeof globalThis;

    globalThis.document = {
      body,
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (text: string) => new FakeText(text),
      querySelectorAll: () => body.querySelectorAll('*'),
      querySelector: (selector: string) => (selector === '#print-picker' ? dialog : body.querySelector(selector)),
    } as unknown as Document;

    try {
      let lang: Language = 'en';
      const button = new FakeElement('button');
      setUpPrint(
        button as unknown as HTMLButtonElement,
        subset,
        async () => [new FakeElement('svg') as unknown as Element],
        (place) => displayPlaceName(place, lang),
      );

      // 1. Open picker in English
      button.click();
      const optionTexts = () => printOptions.querySelectorAll('label').map((el) => el.textContent.trim());
      assert.equal(optionTexts().includes('Convocation Hall'), true);
      assert.equal(optionTexts().includes('Department of Electrical Engineering'), true);
      assert.equal(optionTexts().includes('Cafe Coffee Day'), true);
      dialog.close();

      // 2. Switch to Hindi and reopen picker
      lang = 'hi';
      useText(hi);
      button.click();
      const hiOptions = optionTexts();
      assert.equal(hiOptions.includes('दीक्षान्त भवन'), true);
      assert.equal(hiOptions.includes('महात्मा गाँधी केन्द्रीय पुस्तकालय'), true);
      assert.equal(hiOptions.includes('विद्युत अभियांत्रिकी विभाग'), true);
      assert.equal(hiOptions.includes('Cafe Coffee Day'), true);

      // 3. Confirm print in Hindi and verify the numbered index sheet
      for (const box of printOptions.querySelectorAll('input')) {
        box.checked = box.value === 'convocation-hall' || box.value === 'cafe-coffee-day';
      }
      confirmBtn.click();
      await new Promise((r) => setTimeout(r, 0));

      const printedRows = () => body.querySelectorAll('.print-sheet .print-index p').map((p) => p.textContent);
      assert.deepEqual(printedRows(), ['1. दीक्षान्त भवन', '2. Cafe Coffee Day']);
      assert.equal(body.querySelectorAll('.print-sheet .print-map svg').length, 1);

      // 4. Switch back to English and trigger browser beforeprint: labels update in place while keeping the 2-place map
      lang = 'en';
      useText(en);
      for (const fn of winListeners.get('beforeprint') ?? []) fn();
      assert.deepEqual(printedRows(), ['1. Convocation Hall', '2. Cafe Coffee Day']);
      assert.equal(body.querySelectorAll('.print-sheet .print-map svg').length, 1);
    } finally {
      useText(en);
      globalThis.window = prevWindow;
      globalThis.document = prevDocument;
      globalThis.location = prevLocation;
    }
  });
});
