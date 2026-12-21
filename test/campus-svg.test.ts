import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Geometry } from 'geojson';
import { campusSvg } from '../scripts/campus-svg.ts';
import { checkCampusSvg } from '../scripts/check-map.ts';
import { toTileFeature } from '../scripts/map-data.ts';
import { CAMPUS_BOUNDS, CAMPUS_CENTER } from '../src/campus.ts';
import { campusHeight, campusWidth, projectCampusPoint } from '../src/campus-projection.ts';

const { west, north, east, south } = CAMPUS_BOUNDS;
const [lng, lat] = CAMPUS_CENTER;

test('only restored releases may lack the SVG, and the limit applies to compressed bytes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-svg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'campus.svg');
  assert.throws(() => checkCampusSvg(dir), /ENOENT/);
  checkCampusSvg(dir, true);
  writeFileSync(file, '');
  assert.throws(() => checkCampusSvg(dir, true), /Empty campus.svg/);
  writeFileSync(file, '<svg>' + ' '.repeat(110_000) + '</svg>');
  checkCampusSvg(dir);
  writeFileSync(file, '<svg>' + randomBytes(120_000).toString('base64') + '</svg>');
  assert.throws(() => checkCampusSvg(dir), /100 KB/);
  assert.throws(() => checkCampusSvg(dir, true), /100 KB/);
});

function feature(geometry: Geometry, properties: Record<string, string>) {
  return toTileFeature({ type: 'Feature', geometry, properties })!;
}

test('the campus overview uses north-up metres with the origin at the top left', () => {
  assert.deepEqual(projectCampusPoint(west, north), [0, 0]);
  assert.deepEqual(projectCampusPoint(east, south), [campusWidth, campusHeight]);
  assert.deepEqual(projectCampusPoint(west + 0.001, north - 0.001), [97, 111]);
  assert.match(campusSvg([]), new RegExp(`viewBox="0 0 ${campusWidth} ${campusHeight}"`));
});

test('keeps crossing roads and paths, skipping offscreen and collapsed lines and OSM text', () => {
  const line = (coordinates: number[][], highway = 'primary') =>
    feature({ type: 'LineString', coordinates }, { highway, name: '<script>untrusted</script>' });
  const svg = campusSvg([
    line([[west - 0.01, lat], [east + 0.01, lat]]),
    line([[west, north], [west, north], CAMPUS_CENTER], 'footway'),
    line([[west - 0.02, lat], [west - 0.01, lat]]),
    line([CAMPUS_CENTER, CAMPUS_CENTER]),
  ]);
  assert.match(svg, /class="campus-roads".* d="M-\d+ \d+ \d+ \d+"/);
  assert.ok(svg.includes(`d="M0 0 ${projectCampusPoint(lng, lat).join(' ')}"`));
  assert.doesNotMatch(svg, /script|NaN|undefined/);
});

test('courtyards remain holes and separate parts of a building have their own paths', () => {
  function square(size: number) {
    return [[lng - size, lat - size], [lng + size, lat - size], [lng + size, lat + size],
      [lng - size, lat + size], [lng - size, lat - size]];
  }
  const rings = [square(0.001), square(0.0005)];
  const svg = campusSvg([
    feature({ type: 'Polygon', coordinates: rings }, { building: 'yes' }),
    feature({ type: 'MultiPolygon', coordinates: [rings, [square(0.0002)]] }, { building: 'yes' }),
  ]);
  assert.match(svg, /fill-rule="evenodd"/);
  assert.equal(svg.match(/ZM/g)?.length, 2);
  assert.equal(svg.match(/Z"\/>/g)?.length, 4); // Three building parts and the campus boundary.
});
