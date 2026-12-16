import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatPlaces, validatePlaces, type PlaceCollection } from '../src/places.ts';

function place(properties: Record<string, unknown>, coordinates: unknown = [77.8948, 29.8653]) {
  return { type: 'Feature', properties, geometry: { type: 'Point', coordinates } };
}

function collection(...features: unknown[]) {
  return { type: 'FeatureCollection', features };
}

const library = { id: 'central-library', name: 'Mahatma Gandhi Central Library', category: 'academic' };

test('the real data file is valid and in the standard layout', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const data = JSON.parse(text);
  assert.deepEqual(validatePlaces(data), []);
  assert.equal(formatPlaces(data), text);
});

test('accepts a valid place, with or without an OSM reference', () => {
  assert.deepEqual(validatePlaces(collection(place(library))), []);
  assert.deepEqual(validatePlaces(collection(place({ ...library, osm: 'way/289730185' }))), []);
});

test('rejects something that is not a FeatureCollection', () => {
  assert.equal(validatePlaces([]).length, 1);
  assert.equal(validatePlaces({ type: 'Feature' }).length, 1);
});

test('rejects duplicate and badly formed ids', () => {
  const errors = validatePlaces(collection(place(library), place(library), place({ ...library, id: 'Central Library' })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /already uses this id/);
  assert.match(errors[1]!, /lowercase words joined by hyphens/);
});

test('rejects a missing name and an unknown category', () => {
  const errors = validatePlaces(collection(place({ id: 'x', name: ' ', category: 'canteen' })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /"name" is missing/);
  assert.match(errors[1]!, /"category" must be one of/);
});

test('rejects a malformed OSM reference and unknown properties', () => {
  const errors = validatePlaces(collection(place({ ...library, osm: 'https://osm.org/way/1', floor: 2 })));
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /"osm" must look like/);
  assert.match(errors[1]!, /unknown property "floor"/);
});

test('spots swapped coordinates and places off campus', () => {
  const swapped = validatePlaces(collection(place(library, [29.8653, 77.8948])));
  assert.match(swapped[0]!, /swapped/);
  const delhi = validatePlaces(collection(place(library, [77.209, 28.6139])));
  assert.match(delhi[0]!, /outside the IITR campus/);
});

test('formats one place per line, with rounded coordinates and a fixed key order', () => {
  const data = collection(
    place({ category: 'academic', name: 'Library', id: 'library' }, [77.89480123456, 29.865321]),
  ) as PlaceCollection;
  assert.equal(
    formatPlaces(data),
    '{"type": "FeatureCollection", "features": [\n' +
    '  {"type":"Feature","properties":{"id":"library","name":"Library","category":"academic"},' +
    '"geometry":{"type":"Point","coordinates":[77.894801,29.865321]}}\n' +
    ']}\n',
  );
});

test('sorts places by id in natural order without mutating the input list', () => {
  const p1 = place({ id: 'gate-10', name: 'Gate 10', category: 'academic' });
  const p2 = place({ id: 'central-library', name: 'Library', category: 'academic' });
  const p3 = place({ id: 'gate-2', name: 'Gate 2', category: 'academic' });
  const data = collection(p1, p2, p3) as PlaceCollection;

  const output = formatPlaces(data);
  const parsed = JSON.parse(output) as PlaceCollection;

  assert.deepEqual(
    parsed.features.map((f) => f.properties.id),
    ['central-library', 'gate-2', 'gate-10'],
  );
  assert.deepEqual(
    data.features.map((f) => f.properties.id),
    ['gate-10', 'central-library', 'gate-2'],
  );
});
