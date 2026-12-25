import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { distanceMeters, type LngLat } from '../src/campus.ts';
import type { RoadClosure } from '../src/closures.ts';
import type { Place, PlaceCollection } from '../src/places.ts';
import { createWalkRouter, MAX_SNAP_DISTANCE_METERS, placeSnapDistances } from '../src/walk-route.ts';
import { buildWalkGraph, type WalkwaysData } from '../src/walk-graph.ts';

const origin: LngLat = [77.8962, 29.8664];
const metresPerDegree = 111_320;

function point(east: number, north = 0): LngLat {
  const latitude = origin[1] + north / metresPerDegree;
  const middle = ((origin[1] + latitude) / 2) * Math.PI / 180;
  return [origin[0] + east / (metresPerDegree * Math.cos(middle)), latitude];
}

function place(id: string, coordinates: LngLat): Place {
  return {
    type: 'Feature',
    properties: { id, name: id, category: 'academic' },
    geometry: { type: 'Point', coordinates },
  };
}

function data(nodes: LngLat[], pairs: [number, number][], overrides: Partial<WalkwaysData> = {}): WalkwaysData {
  return {
    nodes,
    edges: pairs.map(([from, to]) => [from, to, 0, 0]),
    entrances: {},
    outlines: {},
    ...overrides,
  };
}

function route(
  network: WalkwaysData,
  places: Place[],
  start: Place,
  finish: Place,
  closures: RoadClosure[] = [],
  now = Date.parse('2026-06-01T12:00:00Z'),
) {
  return createWalkRouter(buildWalkGraph(network), network, places, closures)(start, finish, now);
}

test('finds the shortest of several paths', () => {
  const nodes = [point(0), point(10), point(20), point(0, 10), point(20, 10)];
  const start = place('start', nodes[0]!);
  const finish = place('finish', nodes[2]!);
  const result = route(data(nodes, [[0, 1], [1, 2], [0, 3], [3, 4], [4, 2]]), [start, finish], start, finish);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(Math.abs(result.metres - 20) < 0.1);
  assert.equal(result.coordinates.length, 3);
});

test('returns disconnected when both places snap to different graph components', () => {
  const nodes = [point(0), point(10), point(40), point(50)];
  const start = place('start', nodes[0]!);
  const finish = place('finish', nodes[3]!);
  assert.deepEqual(route(data(nodes, [[0, 1], [2, 3]]), [start, finish], start, finish),
    { ok: false, reason: 'disconnected' });
});

test('returns a distinct failure for the same place', () => {
  const here = place('here', point(0));
  const network = data([point(0), point(10)], [[0, 1]]);
  assert.deepEqual(route(network, [here], here, here), { ok: false, reason: 'same-place' });
});

test('uses all mapped entrances in one route search and selects the better door', () => {
  const nodes = [point(0), point(10), point(20), point(30)];
  const start = place('start', point(0));
  const finish = place('finish', nodes[3]!);
  const network = data(nodes, [[0, 1], [1, 2], [2, 3]], { entrances: { start: [0, 2] } });
  const result = route(network, [start, finish], start, finish);
  assert.equal(result.ok, true);
  if (result.ok) assert.ok(Math.abs(result.metres - 10) < 0.1);
});

test('snaps the connector to the middle of an edge without mutating the base graph', () => {
  const nodes = [point(0), point(10)];
  const start = place('start', point(5, 3));
  const finish = place('finish', nodes[1]!);
  const network = data(nodes, [[0, 1]]);
  const graph = buildWalkGraph(network);
  const result = createWalkRouter(graph, network, [start, finish])(start, finish, 0);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.connectors.start.length, 2);
  assert.ok(Math.abs(distanceMeters(result.connectors.start[0]!, result.connectors.start[1]!) - 3) < 0.1);
  assert.equal(result.coordinates.length, 2);
  assert.deepEqual(graph.edges.map(edge => [edge.from, edge.to]), [[0, 1]]);
});

test('routes between two places snapped to the same edge', () => {
  const nodes = [point(0), point(10)];
  const start = place('start', point(3, 2));
  const finish = place('finish', point(7, 2));
  const result = route(data(nodes, [[0, 1]]), [start, finish], start, finish);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(Math.abs(result.metres - 8) < 0.1);
  assert.equal(result.connectors.start.length, 2);
  assert.equal(result.connectors.finish.length, 2);
});

test('does not snap beyond the named maximum distance', () => {
  const nodes = [point(0), point(10)];
  const start = place('start', point(0, MAX_SNAP_DISTANCE_METERS + 1));
  const finish = place('finish', nodes[1]!);
  assert.deepEqual(route(data(nodes, [[0, 1]]), [start, finish], start, finish),
    { ok: false, reason: 'place-not-connected' });
});

test('active closures block matching stretches but leave parallel and crossing paths open', () => {
  const nodes = [point(0), point(10), point(0, 10), point(10, 10)];
  const network = data(nodes, [[0, 1], [2, 3], [0, 2], [1, 3]]);
  const closure: RoadClosure = {
    title: 'Test closure', reason: 'Test', line: [nodes[0]!, nodes[1]!],
    start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z',
  };
  const start = place('start', nodes[0]!);
  const finish = place('finish', nodes[1]!);
  const detour = route(network, [start, finish], start, finish, [closure]);
  assert.equal(detour.ok, true);
  if (detour.ok) assert.ok(detour.metres > 20);
  const parallelStart = place('parallel-start', nodes[2]!);
  const parallelFinish = place('parallel-finish', nodes[3]!);
  assert.equal(route(network, [parallelStart, parallelFinish], parallelStart, parallelFinish, [closure]).ok, true);
  assert.equal(route(network, [start, parallelStart], start, parallelStart, [closure]).ok, true);
});

test('reports when a closure blocks the only available route and respects its active time', () => {
  const nodes = [point(0), point(10)];
  const network = data(nodes, [[0, 1]]);
  const closure: RoadClosure = {
    title: 'Test closure', reason: 'Test', line: [nodes[0]!, nodes[1]!],
    start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z',
  };
  const start = place('start', nodes[0]!);
  const finish = place('finish', nodes[1]!);
  assert.deepEqual(route(network, [start, finish], start, finish, [closure], Date.parse('2025-12-31T23:59Z')).ok, true);
  assert.deepEqual(route(network, [start, finish], start, finish, [closure], Date.parse('2026-06-01T12:00Z')),
    { ok: false, reason: 'blocked-by-closure' });
  assert.equal(route(network, [start, finish], start, finish, [closure], Date.parse('2027-01-01T00:00Z')).ok, true);
});

test('honors oneway:foot in both directions', () => {
  const nodes = [point(0), point(10)];
  const network = data(nodes, [[0, 1]], { edges: [[0, 1, 0, 1]] });
  const start = place('start', nodes[0]!);
  const finish = place('finish', nodes[1]!);
  assert.equal(route(network, [start, finish], start, finish).ok, true);
  assert.deepEqual(route(network, [start, finish], finish, start), { ok: false, reason: 'disconnected' });
});

test('every ordered pair in real place data returns a route or a stated failure', () => {
  const places = JSON.parse(readFileSync('data/places.geojson', 'utf8')) as PlaceCollection;
  const network = JSON.parse(readFileSync('data/walkways.json', 'utf8')) as WalkwaysData;
  const graph = buildWalkGraph(network);
  const router = createWalkRouter(graph, network, places.features);
  const snapDistances = placeSnapDistances(graph, network, places.features);
  const measured = snapDistances.flatMap(({ id, metres }) => metres === null ? [] : [{ id, metres }])
    .sort((a, b) => a.metres - b.metres);
  const percentile = (fraction: number) => measured[Math.ceil(measured.length * fraction) - 1]!.metres;
  const beyondSnap = snapDistances.filter(({ metres }) => metres === null || metres > MAX_SNAP_DISTANCE_METERS);
  console.log(`Snap distance distribution (${snapDistances.length} places; ${measured.length} connected): min=${measured[0]!.metres.toFixed(1)} m, median=${percentile(0.5).toFixed(1)} m, p90=${percentile(0.9).toFixed(1)} m, p95=${percentile(0.95).toFixed(1)} m, max=${measured.at(-1)!.metres.toFixed(1)} m; over 100 m: ${beyondSnap.map(({ id, metres }) => `${id} (${metres === null ? 'no edge' : metres.toFixed(1) + ' m'})`).join(', ') || 'none'}.`);
  const counts = new Map<string, number>();
  const failures: string[] = [];
  const started = performance.now();
  for (const start of places.features) {
    for (const finish of places.features) {
      if (start.properties.id === finish.properties.id) continue;
      const result = router(start, finish, Date.now());
      if (result.ok) {
        assert.ok(Number.isFinite(result.metres) && result.metres >= 0);
        assert.ok(Number.isInteger(result.walkingMinutes));
      } else {
        assert.ok(['place-not-connected', 'disconnected', 'blocked-by-closure', 'same-place'].includes(result.reason));
        counts.set(result.reason, (counts.get(result.reason) ?? 0) + 1);
        failures.push(`${start.properties.id} -> ${finish.properties.id}: ${result.reason}`);
      }
    }
  }
  const elapsed = performance.now() - started;
  console.log(`Walk route coverage: ${places.features.length ** 2 - places.features.length - failures.length}/${places.features.length ** 2 - places.features.length} pairs routed; failures by reason: ${JSON.stringify(Object.fromEntries(counts))}.`);
  if (failures.length) console.log(`Unrouted pairs: ${failures.join('; ')}`);
  console.log(`Routing all pairs took ${elapsed.toFixed(1)} ms in Node.`);
});
