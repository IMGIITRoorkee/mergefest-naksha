import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/categories.ts';
import type { Place } from '../src/places.ts';
import { numberPlaces, numberSelectedPlaces } from '../src/print-index.ts';

function place(name: string, category: Category): Place {
  return {
    type: 'Feature',
    properties: { id: name.toLowerCase(), name, category },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };
}

test('numbers run through the categories, sorted by name in each', () => {
  const groups = numberPlaces([place('Pool', 'sports'), place('Library', 'academic'), place('LHC', 'academic')]);
  const lines = groups.flatMap((g) => g.places.map((p) => `${p.number}. ${p.place.properties.name}`));
  assert.deepEqual(lines, ['1. LHC', '2. Library', '3. Pool']);
});

test('selection skips empty categories and renumbers in index order without changing the source', () => {
  const places = [place('Pool', 'sports'), place('Library', 'academic'), place('Lab', 'academic'),
    place('Office', 'services'), place('LHC', 'academic')];
  const original = structuredClone(places);
  const groups = numberSelectedPlaces(places, new Set(['pool', 'library', 'lhc']));
  assert.deepEqual(groups.map((group) => group.category), ['academic', 'sports']);
  assert.deepEqual(groups.flatMap((group) => group.places.map(({ number, place }) => [number, place.properties.id])),
    [[1, 'lhc'], [2, 'library'], [3, 'pool']]);
  assert.deepEqual(places, original);
});

test('empty, single and full selections are independent across prints', () => {
  const pool = place('Pool', 'sports');
  const places = [place('Library', 'academic'), pool];
  assert.deepEqual(numberSelectedPlaces(places, new Set()), []);
  assert.deepEqual(numberSelectedPlaces(places, new Set(['pool'])), [
    { category: 'sports', places: [{ number: 1, place: pool }] },
  ]);
  assert.deepEqual(numberSelectedPlaces(places, new Set(['pool', 'library'])), numberPlaces(places));
});
