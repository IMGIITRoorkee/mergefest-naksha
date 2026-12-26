import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature, FeatureCollection } from 'geojson';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { buildingIndex, toTileFeatures } from '../scripts/map-data.ts';
import { highlightOutline } from '../src/building-highlight.ts';
import { listedBuilding, parseBuildings, polygons, type MappedBuilding } from '../src/buildings.ts';
import type { LngLat } from '../src/campus.ts';
import type { Place } from '../src/places.ts';
import { findBuildings } from '../src/search.ts';

function square(x: number, y: number, size: number): LngLat[] {
  return [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
}

const outer = square(77.896, 29.866, 0.0004);
const court = square(77.8961, 29.8661, 0.0001).reverse();
const wing = square(77.897, 29.866, 0.0002);
const hall: MappedBuilding = {
  osm: 'way/12', name: 'Hall', geometry: { type: 'Polygon', coordinates: [outer] },
};

test('the index uses the same public names as the tiles and only campus footprints', () => {
  const feature = (id: number, tags: Record<string, string>, ring = outer): Feature => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: { '@type': 'way', '@id': id, building: 'yes', name: 'Building', ...tags },
  });
  const features = toTileFeatures([
    feature(12, { 'name:en': 'Hall' }),
    feature(13, { building: 'house' }),
    feature(14, { access: 'private', 'name:en': 'Private' }),
    feature(15, { name: ' ' }),
    feature(16, { building: 'no', amenity: 'parking' }),
    feature(17, {}, square(77.88, 29.88, 0.0001)),
    feature(18, {}, [outer[0]!, outer[1]!, [77.88, 29.88], outer[0]!]),
  ]);
  assert.deepEqual(buildingIndex(features), [hall]);
});

test('keeps every part and courtyard of a relation before the tiles split it', () => {
  const geometry = { type: 'MultiPolygon' as const, coordinates: [[outer, court], [wing]] };
  const index = buildingIndex(toTileFeatures([{
    type: 'Feature', geometry,
    properties: { '@type': 'relation', '@id': 42, building: 'yes', name: 'Complex' },
  }]));
  const [building] = parseBuildings(JSON.parse(JSON.stringify(index)));
  assert.equal(building?.osm, 'relation/42');
  assert.deepEqual(polygons(building!.geometry), [[outer, court], [wing]]);
  assert.deepEqual(polygons(hall.geometry), [[outer]]);

  const selected: string[][] = [];
  const updates: FeatureCollection[] = [];
  const source = { setData: (data: FeatureCollection) => updates.push(data) };
  const map = {
    getSource: () => source,
    setGlobalStateProperty(key: string, ids: string[]) {
      assert.equal(key, 'selectedBuildings');
      selected.push(ids);
    },
    on() {},
    off() {},
  } as unknown as MapLibreMap;
  const clear = highlightOutline(map, building!);
  assert.deepEqual(updates[0]?.features.map(f => f.geometry), [
    geometry, { type: 'MultiLineString', coordinates: [outer, court, wing] },
  ]);
  clear();
  assert.deepEqual(updates[1]?.features, []);
  assert.deepEqual(selected, [['relation/42'], []]);
});

test('same-name buildings stay distinct when one later joins the directory under another name', () => {
  const second = { ...hall, osm: 'relation/12' };
  const index = [hall, second, { ...hall, name: 'Hall Annex', osm: 'way/13' }];
  const place: Place = {
    type: 'Feature', geometry: { type: 'Point', coordinates: outer[0]! },
    properties: { id: 'main-hall', name: 'Main Hall', category: 'academic', osm: hall.osm },
  };
  assert.deepEqual(findBuildings(index, [], 'H.a ll'), index);
  assert.deepEqual(findBuildings(index, [place], 'hall'), [second, index[2]]);
  assert.deepEqual(findBuildings(index, [place], 'ann'), [index[2]]);
  assert.deepEqual(findBuildings(index, [], '  '), []);
  place.properties.buildings = [second.osm];
  assert.deepEqual(findBuildings(index, [place], 'hall'), [index[2]]);
});

test('rejects empty, duplicate and broken index entries', () => {
  for (const data of [null, [], {}, [hall, hall], [{ ...hall, osm: 'node/2' }],
    [{ ...hall, geometry: { type: 'Polygon', coordinates: [outer.slice(1)] } }]]) {
    assert.throws(() => parseBuildings(data), /buildings.json/);
  }
});

test("a building in a list has its dot in the middle of all its parts", () => {
  const parts: MappedBuilding = { osm: 'relation/7', name: 'Lab', geometry: { type: 'MultiPolygon', coordinates: [[outer, court], [wing]] } };
  const { properties, geometry } = listedBuilding('building/relation/7', 'Lab, West building', parts);
  assert.deepEqual(properties, { id: 'building/relation/7', name: 'Lab, West building' });
  const [x, y] = geometry.coordinates;
  assert.ok(Math.abs(x - 77.8966) < 1e-9 && Math.abs(y - 29.8662) < 1e-9);
});
