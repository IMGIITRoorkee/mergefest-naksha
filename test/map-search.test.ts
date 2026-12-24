import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature } from 'geojson';
import { toTileFeatures } from '../scripts/map-data.ts';
import { mapSearchIndex } from '../scripts/map-search.ts';
import { distanceToCampusBoundary, type LngLat } from '../src/campus.ts';
import { parseMapSearch, unlistedResults } from '../src/map-search.ts';
import type { Place } from '../src/places.ts';

const point: LngLat = [77.896, 29.866];
const place: Place = {
  type: 'Feature', properties: { id: 'campus-shop', name: 'Campus Shop', category: 'academic' },
  geometry: { type: 'Point', coordinates: point },
};

function node(id: number, name: string, coordinates = point, tags = {}): Feature {
  return { type: 'Feature', geometry: { type: 'Point', coordinates },
    properties: { '@type': 'node', '@id': id, shop: 'stationery', name, ...tags } };
}

function road(id: number, from: number, to: number, highway = 'residential'): Feature {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: [[from, 29.866], [to, 29.866]] },
    properties: { '@type': 'way', '@id': id, highway, name: 'Campus Road' } };
}

test('a reversed connecting way joins both halves but leaves a separate namesake and path alone', () => {
  const rows = mapSearchIndex(toTileFeatures([
    road(1, 77.895, 77.896), road(2, 77.897, 77.898), road(3, 77.897, 77.896),
    road(4, 77.894, 77.8945), road(5, 77.896, 77.897, 'footway'),
  ]), []);
  assert.deepEqual(rows.map(r => r.kind), ['Road', 'Road', 'Path']);
  assert.equal(rows[0]!.geometry.coordinates.length, 3);
  const listed = { ...place, properties: { ...place.properties, osm: 'way/2' } };
  assert.deepEqual(unlistedResults(rows, [listed]).map(r => r.osm), ['way/4', 'way/5']);
});

test('clips a crossing with both ends outside and drops wholly off-campus features', () => {
  const rows = mapSearchIndex(toTileFeatures([
    road(1, 77.85, 77.95), road(2, 77.84, 77.85), node(3, 'Outside', [77.85, 29.866]),
  ]), []);
  assert.equal(rows.length, 1);
  const { geometry } = rows[0]!;
  assert.equal(geometry.type, 'MultiLineString');
  for (const end of geometry.coordinates.flat()) assert.ok(distanceToCampusBoundary(end) < 0.01);
});

test('uses tile privacy filters and excludes generic labels and building duplicates', () => {
  const features = toTileFeatures([
    node(1, 'Private', point, { access: 'private' }), node(2, 'Home', point, { building: 'house' }),
    node(3, ' Gate ', point, { barrier: 'gate' }), node(4, '  '), node(5, 'North Gate', point, { barrier: 'gate' }),
    node(6, 'Campus Shop'), node(7, 'Office'), node(8, 'Shop inside the office'),
  ]);
  const rows = mapSearchIndex(features, [{ name: 'Office', osm: 'way/9', geometry: {
    type: 'Polygon', coordinates: [[point, [77.8961, 29.866], [77.896, 29.8661], point]],
  } }]);
  assert.deepEqual(rows.map(r => r.name), ['North Gate', 'Campus Shop', 'Shop inside the office']);
  assert.deepEqual(unlistedResults(rows, [place]).map(r => r.name), ['North Gate', 'Shop inside the office']);
});

test('a reused index reveals a landmark after a rename or alias removal', () => {
  const rows = mapSearchIndex(toTileFeatures([node(1, 'Campus Shop')]), []);
  const renamed = { ...place, properties: { ...place.properties, name: 'Book Centre' } };
  const aliased = { ...renamed, properties: { ...renamed.properties, aliases: ['Campus Shop'] } };
  assert.deepEqual(unlistedResults(rows, [place]), []);
  assert.deepEqual(unlistedResults(rows, [aliased]), []);
  assert.deepEqual(unlistedResults(rows, [renamed]).map(r => r.osm), ['node/1']);
});

test('a directory entry takes precedence over only its own node even when two names match nearby', () => {
  const rows = mapSearchIndex(toTileFeatures([node(1, 'Campus Shop'), node(2, 'Campus Shop', [77.8961, 29.866])]), []);
  assert.equal(rows.length, 2);
  const listed = { ...place, properties: { ...place.properties, osm: 'node/1' } };
  assert.deepEqual(unlistedResults(rows, [listed]).map(r => r.osm), ['node/2']);
  assert.throws(() => parseMapSearch([...rows, rows[0]]));
  for (const data of [null, [{}], [{ ...rows[0], osm: 'bad' }], [{ ...rows[0], geometry: { type: 'Point', coordinates: [0, 0] } }]]) {
    assert.throws(() => parseMapSearch(data));
  }
});
