import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/categories.ts';
import type { ListedBuilding, Place } from '../src/places.ts';
import { numberPlaces, numberSelectedPlaces, type NumberedGroup } from '../src/print-index.ts';
import { en } from '../src/text-en.ts';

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
  assert.deepEqual(groups.map((group) => group.label(en)), ['Academic', 'Sports']);
  assert.deepEqual(groups.flatMap((group) => group.places.map(({ number, place }) => [number, place.properties.id])),
    [[1, 'lhc'], [2, 'library'], [3, 'pool']]);
  assert.deepEqual(places, original);
});

test('empty, single and full selections are independent across prints', () => {
  const pool = place('Pool', 'sports');
  const places = [place('Library', 'academic'), pool];
  assert.deepEqual(numberSelectedPlaces(places, new Set()), []);
  const words = (groups: NumberedGroup[]) => groups.map(({ label, places }) => ({ label: label(en), places }));
  assert.deepEqual(words(numberSelectedPlaces(places, new Set(['pool']))), [
    { label: 'Sports', places: [{ number: 1, place: pool }] },
  ]);
  assert.deepEqual(words(numberSelectedPlaces(places, new Set(['pool', 'library']))), words(numberPlaces(places)));
});

test('buildings outside the directory are numbered last, under their own heading', () => {
  const geometry = { type: 'Polygon' as const, coordinates: [] };
  const block: ListedBuilding = {
    properties: { id: 'building/way/12', name: 'Bose Block' },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
    building: { osm: 'way/12', name: 'Bose Block', geometry },
  };
  const places = [block, place('Pool', 'sports'), place('Library', 'academic')];
  const groups = numberSelectedPlaces(places, new Set(['pool', 'building/way/12']));
  assert.deepEqual(groups.map(({ label, places }) => [label(en), ...places.map(({ number, place }) => `${number}. ${place.properties.name}`)]), [
    ['Sports', '1. Pool'],
    ['Other buildings', '2. Bose Block'],
  ]);
});
