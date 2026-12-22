import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature, LineString, Position } from 'geojson';
import { toTileFeature } from '../scripts/map-data.ts';
import { pathDetails, pathsInView } from '../src/path-details.ts';
import { basemap } from '../src/basemap.ts';

function way(id: number, coordinates: number[][], tags: Record<string, string> = {}): Feature<LineString> {
  const geometry: LineString = { type: 'LineString', coordinates };
  const properties = { '@type': 'way', '@id': id, highway: 'steps', ...tags };
  return { type: 'Feature', geometry, properties: toTileFeature({ type: 'Feature', geometry, properties })!.properties };
}

const line = [[0, 0], [100, 0]];
const project = (p: Position) => ({ x: p[0]!, y: p[1]! });

test('keeps explicit negatives distinct from missing information on mapped stairs', () => {
  const pool = way(309780721, line, { step_count: '14', ramp: 'no', handrail: 'no' });
  assert.deepEqual(pathDetails(pool.properties!), {
    osm: 'way/309780721', title: 'Stairs', steps: '14', ramp: 'No', handrail: 'No',
  });
  assert.deepEqual(pathDetails(way(1221559402, line).properties!), {
    osm: 'way/1221559402', title: 'Stairs', steps: 'Unknown', ramp: 'Unknown', handrail: 'Unknown',
  });
  assert.equal(pathDetails({ ...pool.properties, step_count: 8 })?.steps, '8');
  assert.equal(pathDetails({ ...pool.properties, step_count: '-2' })?.steps, 'Unknown');
});

test('keeps specific ramp types and handrail sides without inferring wheelchair access', () => {
  const path = way(1, line, {
    highway: 'footway', 'ramp:bicycle': 'yes', 'ramp:wheelchair': 'no', 'handrail:left': 'yes',
  });
  assert.deepEqual(pathDetails(path.properties!), {
    osm: 'way/1', title: 'Path', steps: 'Unknown', ramp: 'wheelchair – No, bicycle – Yes', handrail: 'left – Yes',
  });
  assert.equal(pathDetails(way(2, line, { highway: 'footway' }).properties!), undefined);
  assert.equal(way(3, line, { highway: 'service', ramp: 'yes' }).properties!.ramp, undefined);
});

test('lists a way once across tiles, using the closest fragment for the popup', () => {
  const parts = [way(1, [[-50, 0], [0, 0]]), way(1, line), way(1, line)];
  const matches = pathsInView(parts, project, { x: 57, y: 10 });
  assert.equal(matches.length, 1);
  assert.ok(Math.abs(matches[0]!.point.x - 57) < 1e-6);
  assert.equal(matches[0]!.point.y, 0);
});

test('keeps parallel paths separate and picks by distance to the line within the tap radius', () => {
  const paths = [way(1, line), way(2, [[0, 4], [100, 4]])];
  const tap = { x: 50, y: 8 };
  assert.deepEqual(pathsInView(paths, project, tap, 22).map(p => p.osm), ['way/2', 'way/1']);
  assert.deepEqual(pathsInView(paths, project, tap, 6).map(p => p.osm), ['way/2']);
  assert.deepEqual(pathsInView(paths, project, { x: 123, y: 0 }, 22), []);
});

test('checks every part of a multiline and handles repeated points', () => {
  const path = way(1, line);
  const geometry = { type: 'MultiLineString' as const, coordinates: [line, [[1, 3], [1, 3], [1, 30]]] };
  const [hit] = pathsInView([{ ...path, geometry }], project, { x: 2, y: 20 }, 2);
  assert.deepEqual(hit?.point, { x: 1, y: 20 });
});

test('both themes distinguish stairs by line pattern and width', () => {
  for (const dark of [false, true]) {
    const { layers } = basemap(new URL('https://example.org/map/'), dark, []);
    const stairs = layers.find(layer => layer.id === 'stairs');
    const path = layers.find(layer => layer.id === 'walkways');
    assert.ok(stairs?.type === 'line' && path?.type === 'line');
    assert.deepEqual(stairs.filter, ['==', ['get', 'kind'], 'steps']);
    assert.notDeepEqual(stairs.paint?.['line-dasharray'], path.paint?.['line-dasharray']);
    assert.notDeepEqual(stairs.paint?.['line-width'], path.paint?.['line-width']);
  }
});
