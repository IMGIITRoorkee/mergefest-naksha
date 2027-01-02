import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { toTileFeatures } from '../scripts/map-data.ts';
import { highlightBuilding, tileBounds } from '../src/building-highlight.ts';
import { entranceOffsets, entrancesFor, type Entrance } from '../src/entrances.ts';
import { en } from '../src/text-en.ts';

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
  assert.deepEqual(entrancesFor(['way/42'], doors).map(d => d.label(en)),
    ['Main entrance', 'Mapped entrance · Private access']);
});

test('matches courtyard and separate outer rings of a building relation before tiling', () => {
  const data = toTileFeatures([
    node(1, [1, 1]), node(2, [5, 0]), node(3, [0, 0]),
    building({ type: 'MultiPolygon', coordinates: [[outer, court], [other]] }),
  ]);
  assert.deepEqual(entrancesFor(['relation/42'], data).map(d => d.osm), ['node/1', 'node/2', 'node/3']);
  assert.deepEqual(entrancesFor(['way/42'], data), []);
});

function door(tags = {}): Feature {
  return { ...node(1, [0, 0]), properties: { osm: 'node/1', entrance: 'yes', building: 'way/42', ...tags } };
}

test('deduplicates tile copies and never infers main, public or accessible from entrance=yes', () => {
  assert.deepEqual(entrancesFor(['way/42'], [door(), door(), door({ building: 'way/43' })]).map((d) => ({ ...d, label: d.label(en) })),
    [{ osm: 'node/1', point: [0, 0], label: 'Mapped entrance' }]);
  assert.deepEqual(entrancesFor(['way/42'], []), []);
  assert.deepEqual(entrancesFor(['way/42'], [door({ entrance: 'no' }), door({ osm: 'bad' })]), []);
  const label = (tags: object) => entrancesFor(['way/42'], [door(tags)])[0]!.label(en);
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
  const selected: string[][] = [];
  let doors: Feature[] = [];
  const map = {
    on: (_: string, fn: () => void) => idle.add(fn),
    off: (_: string, fn: () => void) => idle.delete(fn),
    getSource: () => ({ setData() {} }),
    setGlobalStateProperty: (key: string, value: string[]) => {
      assert.equal(key, 'selectedBuildings');
      selected.push(value);
    },
    getBounds: () => ({ contains: () => true }),
    isMoving: () => false, areTilesLoaded: () => true,
    querySourceFeatures: (_: string, { sourceLayer }: { sourceLayer: string }) =>
      sourceLayer === 'building' ? buildings : doors,
  } as unknown as MapLibreMap;
  const shown: string[][] = [];
  const render = (items: Entrance[]) => shown.push(items.map(d => d.osm));
  const close = highlightBuilding(map, [west + .0001, y], render);
  assert.deepEqual(selected.at(-1), ['way/42']);
  assert.equal(shown.length, 0);
  doors = [door(), door()];
  idle.forEach(fn => fn());
  idle.forEach(fn => fn());
  close();
  assert.deepEqual(selected.at(-1), []);
  const next = highlightBuilding(map, [west + .0008, y], render);
  next();
  assert.deepEqual(shown, [['node/1'], []]);
  assert.deepEqual(selected.at(-1), []);
  assert.equal(idle.size, 0);
});

test('outlines and numbers the doors of every listed building, then clears them all on close', () => {
  const tile = { z: 17, x: 93890, y: 54000 };
  const { west, south, east, north } = tileBounds(tile);
  const box = (from: number, to: number) => {
    const [x0, x1] = [from, to].map((t) => west + (east - west) * t) as [number, number];
    const [y0, y1] = [south + (north - south) * 0.4, south + (north - south) * 0.6];
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  };
  const building = (osm: string, from: number, to: number) => ({
    tile, geometry: { type: 'Polygon', coordinates: [box(from, to)] }, properties: { osm },
  });
  const buildings = [building('way/42', 0.1, 0.2), building('way/43', 0.3, 0.4), building('way/44', 0.5, 0.6)];
  const doors = [door(), door({ osm: 'node/2', building: 'way/43' }), door({ osm: 'node/3', building: 'way/44' })];
  const selected: string[][] = [];
  const drawn: number[] = [];
  const map = {
    on() {}, off() {},
    setGlobalStateProperty: (_: string, ids: string[]) => selected.push(ids),
    getSource: () => ({ setData: ({ features }: { features: Feature[] }) =>
      drawn.push(features.filter((f) => f.geometry.type === 'Polygon').length) }),
    getBounds: () => ({ contains: () => true }),
    isMoving: () => false, areTilesLoaded: () => true,
    querySourceFeatures: (_: string, { sourceLayer }: { sourceLayer: string }) =>
      sourceLayer === 'building' ? buildings : doors,
  } as unknown as MapLibreMap;
  const shown: string[][] = [];
  const close = highlightBuilding(map, [west + (east - west) * 0.15, (south + north) / 2],
    (items) => shown.push(items.map((d) => d.osm)), ['way/42', 'way/43', 'way/99']);
  close();
  assert.deepEqual(drawn, [0, 2, 0]);
  assert.deepEqual(selected, [[], ['way/42', 'way/43'], []]);
  assert.deepEqual(shown, [['node/1', 'node/2'], []]);
});
