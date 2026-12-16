import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatPlaces, groupPlaces, validatePlaces, type Place, type PlaceCollection } from '../src/places.ts';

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

test('the campus outline is a closed polygon from the documented OSM way', () => {
  const text = readFileSync(new URL('../data/campus-boundary.json', import.meta.url), 'utf8');
  const data = JSON.parse(text);
  assert.equal(data.features[0].properties.osm, 'way/52435788');
  const ring = data.features[0].geometry.coordinates[0];
  assert.ok(ring.length > 4);
  assert.deepEqual(ring[0], ring.at(-1));
});

test('shows the mapped Main Gate as a validated place', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const data = JSON.parse(text) as PlaceCollection;
  const mainGate = data.features.find(({ properties }) => properties.id === 'main-gate');
  assert.ok(mainGate);
  assert.equal(mainGate.properties.osm, 'node/2696640220');
  assert.deepEqual(validatePlaces(collection(mainGate)), []);
});

test('accepts a valid place, with or without an OSM reference', () => {
  assert.deepEqual(validatePlaces(collection(place(library))), []);
  assert.deepEqual(validatePlaces(collection(place({ ...library, osm: 'way/289730185' }))), []);
});

test('rejects something that is not a FeatureCollection', () => {
  assert.equal(validatePlaces([]).length, 1);
  assert.equal(validatePlaces({ type: 'Feature' }).length, 1);
});

test('accepts, preserves and validates optional aliases', () => {
  const data = collection(place({ ...library, aliases: ['MGCL', 'Central Lib'] }));
  assert.deepEqual(validatePlaces(data), []);
  assert.deepEqual(JSON.parse(formatPlaces(data as PlaceCollection)), data);

  for (const aliases of ['MGCL', [1], [' '], [' . ']]) {
    assert.match(validatePlaces(collection(place({ ...library, aliases })))[0]!, /alias/);
  }
});

test('rejects aliases shared by different places after normalizing them', () => {
  const data = collection(
    place({ ...library, aliases: ['MGCL'] }),
    place({ ...library, id: 'another-library', aliases: ['M. G. C. L.'] }),
  );
  assert.match(validatePlaces(data)[0]!, /another place already uses the alias/);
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
  assert.match(delhi[0]!, /about \d+ m outside/);
});

test('uses the campus outline for nearby places and gate tolerance', () => {
  const inside = validatePlaces(collection(place(library, [77.896574, 29.864672])));
  assert.deepEqual(inside, []);

  // The issue's Roorkee Roadways bus stand example sits outside the campus.
  const busStand = validatePlaces(collection(place(library, [77.8890898, 29.864285])));
  assert.match(busStand[0]!, /about 120 m outside the IITR campus/);

  // The main gate is roughly 11 m outside the OSM line; the 15 m allowance
  // keeps it usable. Century Gate is an OSM node on the outline itself.
  const mainGate = validatePlaces(collection(place(library, [77.8893531, 29.865426])));
  assert.deepEqual(mainGate, []);
  const centuryGate = validatePlaces(collection(place(library, [77.8901867, 29.8686858])));
  assert.deepEqual(centuryGate, []);

  // A point just beyond the southeast corner stays within the gate allowance.
  const nearCorner = validatePlaces(collection(place(library, [77.9030635, 29.8597175])));
  assert.deepEqual(nearCorner, []);

  // The inward bend leaves a false-positive pocket inside the old rectangle.
  const inwardBend = validatePlaces(collection(place(library, [77.901, 29.862])));
  assert.match(inwardBend[0]!, /outside the IITR campus/);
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

test('groups places in category order, sorted by name, without empty categories', () => {
  const places = [
    place({ id: 'pool', name: 'Pool', category: 'sports' }),
    place({ id: 'block-10', name: 'Block 10', category: 'academic' }),
    place({ id: 'annexe', name: 'annexe', category: 'academic' }),
    place({ id: 'block-2', name: 'Block 2', category: 'academic' }),
  ] as unknown as Place[];
  const groups = groupPlaces(places).map((g) => [g.category, g.places.map((p) => p.properties.name)]);
  assert.deepEqual(groups, [
    ['academic', ['annexe', 'Block 2', 'Block 10']],
    ['sports', ['Pool']],
  ]);
});

test('every place in the real data file is in the list exactly once', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  const { features } = JSON.parse(text) as PlaceCollection;
  const listed = groupPlaces(features).flatMap((g) => g.places.map((p) => p.properties.id));
  assert.deepEqual(listed.sort(), features.map((p) => p.properties.id).sort());
});
