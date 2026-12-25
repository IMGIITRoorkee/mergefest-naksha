import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LngLat } from '../src/campus.ts';
import type { Place } from '../src/places.ts';
import { buildWalkways } from '../scripts/update-walkways.ts';
import type { OsmElement } from '../scripts/osm-place.ts';

const centre: LngLat = [77.8962, 29.8664];
const east = (metres: number): LngLat => [
  centre[0] + metres / (111_320 * Math.cos(centre[1] * Math.PI / 180)),
  centre[1],
];

function node(id: number, point: LngLat, tags?: Record<string, string>): OsmElement {
  return { type: 'node', id, lon: point[0], lat: point[1], ...(tags ? { tags } : {}) };
}

function way(id: number, nodes: number[], tags: Record<string, string>): OsmElement {
  return { type: 'way', id, nodes, tags };
}

const buildingPlace: Place = {
  type: 'Feature',
  properties: { id: 'hall', name: 'Hall', category: 'academic', buildings: ['relation/8'] },
  geometry: { type: 'Point', coordinates: centre },
};

test('filters pedestrian access with foot precedence, excludes areas, and honors only foot oneway', () => {
  const elements: OsmElement[] = [
    node(1, east(0)), node(2, east(10)), node(3, east(20)), node(4, east(30)), node(5, east(40)),
    way(10, [1, 2], { highway: 'footway', access: 'private', foot: 'yes', 'oneway:foot': 'yes' }),
    way(11, [2, 3], { highway: 'path', access: 'no', foot: 'permissive', 'oneway:foot': '-1' }),
    way(12, [3, 4], { highway: 'residential', foot: 'private' }),
    way(13, [4, 5], { highway: 'path', area: 'yes' }),
  ];
  const data = buildWalkways(elements, []);
  assert.equal(data.edges.length, 2);
  assert.deepEqual(data.edges.map(([, , , direction]) => direction), [1, -1]);
  assert.equal(data.edges.every(([, , steps]) => steps === 0), true);
});

test('connects only shared OSM nodes and a pedestrian-blocking barrier breaks the way', () => {
  const elements: OsmElement[] = [
    node(1, east(0)), node(2, east(10)), node(3, east(20), { barrier: 'gate', foot: 'private' }),
    node(4, east(30)), node(5, [centre[0] + 10 / 111_320, centre[1] - 10 / 111_320]),
    node(6, [centre[0] + 10 / 111_320, centre[1] + 10 / 111_320]),
    way(1, [1, 2, 3, 4], { highway: 'footway' }),
    way(2, [5, 6], { highway: 'footway' }),
  ];
  const data = buildWalkways(elements, []);
  assert.equal(data.edges.length, 2);
  assert.deepEqual(data.edges[0]!.slice(0, 2), [0, 1]);
  assert.notEqual(data.edges[0]![0], data.edges[1]![0]);
  assert.notEqual(data.edges[0]![1], data.edges[1]![1]);
});

test('matches entrances and multipolygon outlines through listed building references', () => {
  const elements: OsmElement[] = [
    node(1, east(0), { entrance: 'main' }),
    node(2, east(10), { entrance: 'yes', access: 'private' }),
    node(3, east(20), { entrance: 'exit' }),
    node(4, east(30)),
    way(10, [1, 2, 3, 4, 1], { building: 'yes' }),
    { type: 'relation', id: 8, tags: { type: 'multipolygon', building: 'yes' },
      members: [{ type: 'way', ref: 10, role: 'outer' }] },
  ];
  const data = buildWalkways(elements, [buildingPlace]);
  assert.deepEqual(data.entrances.hall, [0]);
  assert.deepEqual(data.outlines.hall, [[0, 1, 2, 3, 0]]);
});
