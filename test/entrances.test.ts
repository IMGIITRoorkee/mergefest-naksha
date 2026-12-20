import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { toTileFeatures } from '../scripts/map-data.ts';
import { highlightBuilding, tileBounds } from '../src/building-highlight.ts';
import { entranceOffsets, entrancesFor, type Entrance } from '../src/entrances.ts';
import { SELECTED_BUILDING } from '../src/landmark-layers.ts';

const outer = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
const court = [[1, 1], [1, 2], [2, 2], [2, 1], [1, 1]];
const other = [[5, 0], [6, 0], [6, 1], [5, 1], [5, 0]];

function building(geometry: Polygon | MultiPolygon): Feature {
  const type = geometry.type === 'Polygon' ? 'way' : 'relation';
  return { type: 'Feature', geometry, properties: { '@id': 42, '@type': type, building: 'yes' } };
}

function node(id: number, coordinates: number[], tags = {}): Feature {
  return {
    type: 'Feature', geometry: { type: 'Point', coordinates },
    properties: { '@type': 'node', '@id': id, entrance: 'yes', ...tags },
  };
}

test('extracts only mapped doors on the outline and keeps gate data separate', () => {
  const data = toTileFeatures([
    building({ type: 'Polygon', coordinates: [outer] }),
    node(1, [0, 0], { barrier: 'gate', access: 'private', name: 'Home', wheelchair: 'limited' }),
    node(2, [4, 4], { entrance: 'no' }), node(3, [4.001, 0]), node(4, [2, 2]),
    node(5, [4, 0], { entrance: undefined }),
  ]);
  assert.ok(data.some(f => f.tippecanoe.layer === 'gate'));
  const doors = data.filter(f => f.tippecanoe.layer === 'entrance');
  assert.deepEqual(doors.map(d => d.properties), [{
    osm: 'node/1', building: 'way/42', entrance: 'yes', access: 'private', wheelchair: 'limited',
  }]);
});

test('keeps distinct entrance IDs at one vertex and emits each ID once per building', () => {
  const data = toTileFeatures([
    building({ type: 'Polygon', coordinates: [outer] }),
    node(1, [0, 0], { entrance: 'main' }),
    node(2, [0, 0], { access: 'private' }),
    node(1, [0, 0], { entrance: 'main' }),
  ]);
  const doors = data.filter(f => f.tippecanoe.layer === 'entrance');
  assert.deepEqual(doors.map(d => d.properties.osm), ['node/1', 'node/2']);
  assert.deepEqual(entrancesFor('way/42', doors).map(d => d.label),
    ['Main entrance', 'Mapped entrance · Private access']);
});

test('matches courtyard and separate outer rings of a building relation before tiling', () => {
  const data = toTileFeatures([
    node(1, [1, 1]), node(2, [5, 0]), node(3, [0, 0]),
    building({ type: 'MultiPolygon', coordinates: [[outer, court], [other]] }),
  ]);
  assert.deepEqual(entrancesFor('relation/42', data).map(d => d.osm), ['node/1', 'node/2', 'node/3']);
  assert.deepEqual(entrancesFor('way/42', data), []);
});

function door(tags = {}): Feature {
  return { ...node(1, [0, 0]), properties: { osm: 'node/1', entrance: 'yes', building: 'way/42', ...tags } };
}

test('deduplicates tile copies and never infers main, public or accessible from entrance=yes', () => {
  assert.deepEqual(entrancesFor('way/42', [door(), door(), door({ building: 'way/43' })]),
    [{ osm: 'node/1', point: [0, 0], label: 'Mapped entrance' }]);
  assert.deepEqual(entrancesFor('way/42', []), []);
  assert.deepEqual(entrancesFor('way/42', [door({ entrance: 'no' }), door({ osm: 'bad' })]), []);
  const label = (tags: object) => entrancesFor('way/42', [door(tags)])[0]!.label;
  assert.equal(label({ entrance: 'main', wheelchair: 'yes' }), 'Main entrance · Wheelchair accessible');
  assert.equal(label({ access: 'private', wheelchair: 'limited' }), 'Mapped entrance · Private access · Limited wheelchair access');
  assert.equal(label({ access: 'no', wheelchair: 'no' }), 'Mapped entrance · No access · No wheelchair access');
  assert.equal(label({ entrance: 'exit' }), 'Exit only');
});

test('keeps the popup clear of mapped doors above and below the place', () => {
  const offsets = entranceOffsets([{ x: -46, y: -40 }, { x: 22, y: 30 }], 208, 210);
  assert.deepEqual(offsets.bottom, [0, -60]);
  assert.deepEqual(offsets.top, [0, 50]);
});

test('selection follows the highlighted building across tile cuts, late loads, switches and close', () => {
  const tile = { z: 17, x: 93890, y: 54000 };
  const { west, south, north } = tileBounds(tile);
  const y = (south + north) / 2;
  const ring = [[west - .0003, y - .0003], [west + .0003, y - .0003],
    [west + .0003, y + .0003], [west - .0003, y + .0003], [west - .0003, y - .0003]];
  const buildings = [tile, { ...tile, x: tile.x - 1 }].map(t => ({
    tile: t, geometry: { type: 'Polygon', coordinates: [ring] }, properties: { osm: 'way/42' },
  }));
  const idle = new Set<() => void>();
  let doors: Feature[] = [];
  const selected: string[] = [];
  const map = {
    setGlobalStateProperty: (name: string, osm: string) => {
      assert.equal(name, SELECTED_BUILDING);
      selected.push(osm);
    },
    on: (_: string, fn: () => void) => idle.add(fn),
    off: (_: string, fn: () => void) => idle.delete(fn),
    getSource: () => ({ setData() {} }),
    getBounds: () => ({ contains: () => true }),
    isMoving: () => false, areTilesLoaded: () => true,
    querySourceFeatures: (_: string, { sourceLayer }: { sourceLayer: string }) =>
      sourceLayer === 'building' ? buildings : doors,
  } as unknown as MapLibreMap;
  const shown: string[][] = [];
  const render = (items: Entrance[]) => shown.push(items.map(d => d.osm));
  const close = highlightBuilding(map, [west + .0001, y], render);
  assert.equal(shown.length, 0);
  doors = [door(), door()];
  idle.forEach(fn => fn());
  idle.forEach(fn => fn());
  close();
  const next = highlightBuilding(map, [west + .0008, y], render);
  next();
  assert.deepEqual(shown, [['node/1'], []]);
  assert.equal(idle.size, 0);
  assert.ok(selected.includes('way/42'), 'the 3D model of the building is told it is selected');
  assert.equal(selected.at(-1), '', 'and told again when the popup closes');
});
