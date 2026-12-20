import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setUpPlaceSearch, type BuildingSearch } from '../src/place-search.ts';
import type { Place } from '../src/places.ts';

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  id = '';
  hidden = false;
  textContent = '';
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, Listener[]>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ preventDefault() {}, ...event });
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  scrollIntoView(): void {}
}

class FakeInput extends FakeElement {
  value = '';
  focused = false;

  focus(): void {
    this.focused = true;
  }
}

const samplePlaces: Place[] = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [77.896, 29.865] },
    properties: {
      id: 'new-lecture-hall-complex',
      name: 'New Lecture Hall Complex',
      category: 'academic',
      aliases: ['LHC'],
    },
  },
];

function createSearchFixture(buildings?: BuildingSearch) {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => new FakeElement(),
  } as unknown as Document;

  const input = new FakeInput();
  const clearButton = new FakeElement();
  const list = new FakeElement();
  list.hidden = true;
  const status = new FakeElement();
  const chosen: Place[] = [];
  const digipins: string[] = [];

  setUpPlaceSearch(
    input as unknown as HTMLInputElement,
    clearButton as unknown as HTMLButtonElement,
    list as unknown as HTMLUListElement,
    status as unknown as HTMLParagraphElement,
    samplePlaces,
    (place) => chosen.push(place),
    (code) => digipins.push(code),
    undefined,
    buildings,
  );

  return {
    input,
    clearButton,
    list,
    status,
    chosen,
    digipins,
    cleanup() {
      globalThis.document = previousDocument;
    },
  };
}

const mapped = {
  name: 'Lecture Hall', osm: 'way/42',
  geometry: { type: 'Polygon', coordinates: [[[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]]] },
};

test('first focus loads buildings after directory results without losing keyboard selection', async t => {
  let loads = 0;
  let selected = '';
  const { input, list, status, cleanup } = createSearchFixture({
    load: async () => { loads++; return [mapped]; },
    choose: building => { selected = building.osm; },
  });
  t.after(cleanup);
  assert.equal(loads, 0);
  input.dispatch('focus');
  input.value = 'lecture';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(status.textContent, '1 match');
  await Promise.resolve();
  assert.equal(loads, 1);
  assert.equal(status.textContent, '2 matches');
  assert.equal(input.attributes.get('aria-activedescendant'), list.children[0]!.id);
  assert.equal(list.children[1]!.attributes.get('aria-label'), 'Other mapped buildings');
  input.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(input.attributes.get('aria-activedescendant'), 'building-result-way-42');
  input.dispatch('keydown', { key: 'Enter' });
  assert.equal(selected, 'way/42');
  assert.equal(input.value, 'Lecture Hall');
  assert.equal(list.hidden, true);
});

test('an index that arrives after Escape does not reopen the list', async t => {
  const { input, list, status, cleanup } = createSearchFixture({ load: async () => [mapped], choose() {} });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = 'lecture';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Escape' });
  await Promise.resolve();
  assert.equal(list.hidden, true);
  assert.equal(status.textContent, '');
});

test('directory search still works when the index request fails', async t => {
  const { input, status, chosen, cleanup } = createSearchFixture({
    load: async () => { throw new Error('offline'); }, choose() {},
  });
  t.after(cleanup);
  input.dispatch('focus');
  input.value = 'Bose Block';
  input.dispatch('input');
  assert.equal(status.textContent, 'Searching mapped buildings…');
  await Promise.resolve();
  assert.equal(status.textContent, 'No matching places.');
  input.value = 'LHC';
  input.dispatch('input');
  input.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(chosen, samplePlaces);
});

test('category results expose their label and count and support keyboard selection', () => {
  const { input, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'academic';
    input.dispatch('input');
    assert.equal(status.textContent, '1 match');
    assert.equal(list.children[0]!.children[0]!.textContent, 'Academic');
    input.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(input.attributes.get('aria-activedescendant'), list.children[0]!.id);
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(chosen, samplePlaces);
    assert.equal(status.textContent, '');
  } finally {
    cleanup();
  }
});

test('clear button shows only when the search box has text', () => {
  const { input, clearButton, cleanup } = createSearchFixture();
  try {
    assert.equal(clearButton.hidden, true);

    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(clearButton.hidden, false);

    input.value = '';
    input.dispatch('input');
    assert.equal(clearButton.hidden, true);
  } finally {
    cleanup();
  }
});

test('pressing clear empties the box, closes results, hides itself, and focuses the input', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'LHC';
    input.dispatch('input');
    assert.equal(list.hidden, false);
    assert.equal(list.children.length, 1);

    input.focused = false;
    clearButton.dispatch('click');

    assert.equal(input.value, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(list.hidden, true);
    assert.equal(list.children.length, 0);
    assert.equal(input.attributes.get('aria-expanded'), 'false');
    assert.equal(status.textContent, '');
    assert.equal(input.focused, true);
    assert.equal(chosen.length, 0);
  } finally {
    cleanup();
  }
});

test('pressing clear removes the "No matching places." message and stays visible after choosing a place', () => {
  const { input, clearButton, list, status, chosen, cleanup } = createSearchFixture();
  try {
    input.value = 'nowhere';
    input.dispatch('input');
    assert.equal(status.textContent, 'No matching places.');
    assert.equal(clearButton.hidden, false);

    clearButton.dispatch('click');
    assert.equal(input.value, '');
    assert.equal(status.textContent, '');
    assert.equal(clearButton.hidden, true);
    assert.equal(input.focused, true);

    input.value = 'LHC';
    input.dispatch('input');
    list.children[0]!.dispatch('click');
    assert.equal(chosen.length, 1);
    assert.equal(input.value, 'New Lecture Hall Complex');
    assert.equal(clearButton.hidden, false);
  } finally {
    cleanup();
  }
});

test('a typed DIGIPIN is offered first and jumps to that spot', () => {
  const { input, list, status, digipins, cleanup } = createSearchFixture();
  try {
    input.value = 'cpm-235-jlkl';
    input.dispatch('input');
    assert.equal(status.textContent, '1 match');
    assert.equal(list.children[0]!.textContent, 'CPM 235J LKL');
    assert.equal(list.children[0]!.children[0]!.textContent, 'DIGIPIN');
    input.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(digipins, ['CPM235JLKL']);
    assert.equal(input.value, 'CPM 235J LKL');
  } finally {
    cleanup();
  }
});

test('text that only looks a bit like a DIGIPIN is searched as a place name', () => {
  const { input, list, status, digipins, cleanup } = createSearchFixture();
  try {
    // 0 and 1 aren't DIGIPIN symbols, and a code has exactly 10.
    for (const text of ['CPM235JLK0', 'CPM235JLK', 'CPM235JLKLL']) {
      input.value = text;
      input.dispatch('input');
      assert.equal(status.textContent, 'No matching places.');
      assert.equal(list.children.length, 0);
    }
    assert.deepEqual(digipins, []);
  } finally {
    cleanup();
  }
});
