import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature, Position } from 'geojson';
import { toTileFeature } from '../scripts/map-data.ts';
import { fitRectangle, pitchSurface, sportsMarkings, SPORTS } from '../scripts/sports-fields.ts';

const ORIGIN = [77.8955, 29.867];
const X_SCALE = 111_320 * Math.cos((ORIGIN[1]! * Math.PI) / 180);

/** A closed outline from points in metres around campus. */
function outline(points: [number, number][]): Position[] {
  const ring = points.map(([x, y]) => [ORIGIN[0]! + x / X_SCALE, ORIGIN[1]! + y / 111_320]);
  return [...ring, ring[0]!];
}

/** A rectangle [length] × [width] m, its long side turned [degrees] from east. */
function rectangle(length: number, width: number, degrees = 0): Position[] {
  const a = (degrees * Math.PI) / 180;
  const corners: [number, number][] = [[-length / 2, -width / 2], [length / 2, -width / 2], [length / 2, width / 2], [-length / 2, width / 2]];
  return outline(corners.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]));
}

function pitch(ring: Position[], tags: Record<string, string>, id = 1): Feature {
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { '@type': 'way', '@id': id, ...tags } };
}

/** Back to metres, to check where markings ended up. */
const toMeters = ([lng, lat]: Position): [number, number] => [(lng! - ORIGIN[0]!) * X_SCALE, (lat! - ORIGIN[1]!) * 111_320];

function insidePolygon([x, y]: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

test('fitting finds the size and direction of a turned field', () => {
  for (const degrees of [0, 17, 45, 90, 135, 172]) {
    const box = fitRectangle(rectangle(30, 18, degrees))!;
    assert.ok(Math.abs(box.length - 30) < 0.01 && Math.abs(box.width - 18) < 0.01, `${degrees}°: ${box.length} × ${box.width}`);
    assert.ok(Math.abs(box.angle - (degrees * Math.PI) / 180) < 0.001, `${degrees}°: angle ${box.angle}`);
    assert.ok(box.fill > 0.999);
    assert.deepEqual(toMeters(box.center).map((n) => Math.round(n * 100) / 100), [0, 0]);
  }
});

test('fitting tells how much of its box an outline fills', () => {
  const triangle = outline([[0, 0], [20, 0], [0, 10]]);
  assert.ok(Math.abs(fitRectangle(triangle)!.fill - 0.5) < 0.01);
  assert.equal(fitRectangle([[77.9, 29.8], [77.9, 29.8]]), undefined);
});

for (const [sport, { length, width }] of Object.entries(SPORTS)) {
  test(`${sport} markings sit inside a turned field with a little room around`, () => {
    const field = rectangle(length + 4, width + (sport === 'cricket' ? 60 : 4), 33);
    const { markings, skipped } = sportsMarkings([pitch(field, { leisure: 'pitch', sport })]);
    assert.deepEqual(skipped, []);
    assert.ok(markings.length > 0);
    const ring = field.map(toMeters);
    for (const marking of markings) {
      assert.equal(marking.properties.kind, sport);
      assert.equal(marking.properties.osm, 'way/1');
      assert.equal(marking.tippecanoe.layer, 'marking');
      for (const point of marking.geometry.coordinates as Position[]) {
        assert.ok(insidePolygon(toMeters(point), ring), `${sport}: ${toMeters(point)} is outside the field`);
      }
    }
  });
}

test('a field a little smaller than the rules gets slightly smaller markings', () => {
  // The campus tennis courts are mapped 25.4 × 10.8 m, against 10.97 m in the rules.
  const field = rectangle(25.4, 10.8, 20);
  const { markings, skipped } = sportsMarkings([pitch(field, { leisure: 'pitch', sport: 'tennis' })]);
  assert.deepEqual(skipped, []);
  // The court is as wide as the field, so its sides lie on the outline: check against one 1 cm bigger.
  const ring = rectangle(25.42, 10.82, 20).map(toMeters);
  for (const marking of markings) {
    for (const point of marking.geometry.coordinates as Position[]) assert.ok(insidePolygon(toMeters(point), ring));
  }
  const [a, b] = (markings[0]!.geometry.coordinates as Position[]).map(toMeters);
  assert.ok(Math.abs(Math.hypot(b![0] - a![0], b![1] - a![1]) - 23.77 * (10.8 / 10.97)) < 0.01);
});

test('markings line up with the long side of the field', () => {
  const { markings } = sportsMarkings([pitch(rectangle(30, 16, 60), { leisure: 'pitch', sport: 'tennis' })]);
  // The first line is the outline of the court: its first side runs along the length.
  const [a, b] = (markings[0]!.geometry.coordinates as Position[]).map(toMeters);
  const direction = (Math.atan2(b![1] - a![1], b![0] - a![0]) * 180) / Math.PI;
  assert.ok(Math.abs(direction - 60) < 0.01, `${direction}°`);
  assert.ok(Math.abs(Math.hypot(b![0] - a![0], b![1] - a![1]) - 23.77) < 0.01);
});

test('a field too small or too big for its sport is left plain, with the reason', () => {
  const { markings, skipped } = sportsMarkings([
    pitch(rectangle(20, 9), { leisure: 'pitch', sport: 'tennis' }, 1),
    pitch(rectangle(50, 20), { leisure: 'pitch', sport: 'volleyball' }, 2),
  ]);
  assert.deepEqual(markings, []);
  assert.deepEqual(skipped, [
    { osm: 'way/1', what: 'tennis', reason: '20.0 × 9.0 m is too small for a 23.77 × 10.97 m court' },
    { osm: 'way/2', what: 'volleyball', reason: '50.0 × 20.0 m is too big for one 18 × 9 m court' },
  ]);
});

test('a field whose outline isn\'t a rectangle is left plain', () => {
  const lShape = outline([[0, 0], [40, 0], [40, 10], [20, 10], [20, 25], [0, 25]]);
  const { markings, skipped } = sportsMarkings([pitch(lShape, { leisure: 'pitch', sport: 'basketball' })]);
  assert.deepEqual(markings, []);
  assert.match(skipped[0]!.reason, /isn't a rectangle/);
});

test('a field with a corner cut off is left plain if the markings would cross it', () => {
  // Reported in review: a 28 × 15 m basketball court with a 3 × 2 m corner
  // missing fills over 90% of its box, but the court's own corner is outside.
  const cut = outline([[-14, -7.5], [14, -7.5], [14, 5.5], [11, 7.5], [-14, 7.5]]);
  const { markings, skipped } = sportsMarkings([pitch(cut, { leisure: 'pitch', sport: 'basketball' })]);
  assert.deepEqual(markings, []);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0]!.reason, /markings would cross the outline \(\d+\.\d m outside it\)/);
  // With room around the court, the same cut misses the markings.
  const roomy = outline([[-16, -9.5], [16, -9.5], [16, 7.5], [13, 9.5], [-16, 9.5]]);
  assert.deepEqual(sportsMarkings([pitch(roomy, { leisure: 'pitch', sport: 'basketball' })]).skipped, []);
});

test('a pitch with no sport tag is reported; unknown sports are skipped quietly', () => {
  const { skipped } = sportsMarkings([
    pitch(rectangle(30, 18), { leisure: 'pitch' }, 1),
    pitch(rectangle(30, 18), { leisure: 'pitch', sport: 'kabaddi' }, 2),
  ]);
  assert.deepEqual(skipped, [{ osm: 'way/1', what: 'pitch', reason: 'no `sport` tag' }]);
});

test('OSM\'s football means soccer, and hockey means field hockey', () => {
  const { markings } = sportsMarkings([
    pitch(rectangle(110, 72), { leisure: 'pitch', sport: 'football' }, 1),
    pitch(rectangle(95, 58), { leisure: 'pitch', sport: 'hockey' }, 2),
  ]);
  assert.deepEqual([...new Set(markings.map((m) => m.properties.kind))], ['soccer', 'field_hockey']);
});

test('a big enough cricket ground gets its 30-yard circle too', () => {
  const count = (width: number) => sportsMarkings([pitch(rectangle(140, width), { leisure: 'pitch', sport: 'cricket' })]).markings.length;
  assert.equal(count(130), count(30) + 1);
});

/** A 400 m track outline: two straights joined by half circles. */
function track(lengthOfBox: number, widthOfBox: number): Position[] {
  const r = widthOfBox / 2;
  const h = (lengthOfBox - widthOfBox) / 2;
  const points: [number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / 24;
    points.push([h + r * Math.cos(a), r * Math.sin(a)]);
  }
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / 24;
    points.push([-h + r * Math.cos(a), r * Math.sin(a)]);
  }
  return outline(points);
}

test('a running track gets one line per lane edge, inside its outline', () => {
  const ring = track(176.9, 92.5);
  const { markings, skipped } = sportsMarkings([
    { type: 'Feature', geometry: { type: 'LineString', coordinates: ring }, properties: { '@type': 'way', '@id': 7, leisure: 'track', sport: 'running', lanes: '8' } },
  ]);
  assert.deepEqual(skipped, []);
  assert.equal(markings.length, 9);
  const meters = ring.map(toMeters);
  for (const lane of markings.slice(1)) {
    for (const point of lane.geometry.coordinates as Position[]) assert.ok(insidePolygon(toMeters(point), meters));
  }
});

test('an outline that isn\'t track-shaped, like a square ground, gets no lanes', () => {
  const { markings, skipped } = sportsMarkings([pitch(rectangle(264, 254, 15), { leisure: 'track', name: 'Lal Bahadur Shastri Stadium' })]);
  assert.deepEqual(markings, []);
  assert.match(skipped[0]!.reason, /doesn't look like a track \(264\.0 × 254\.0 m/);
});

test('pitches are coloured by their surface', () => {
  assert.equal(pitchSurface('grass'), 'grass');
  assert.equal(pitchSurface('artificial_turf'), 'grass');
  assert.equal(pitchSurface('clay'), 'clay');
  assert.equal(pitchSurface('concrete'), 'hard');
  assert.equal(pitchSurface('acrylic'), 'hard');
  assert.equal(pitchSurface(undefined), undefined);
  assert.equal(pitchSurface('unknown'), undefined);
  const tile = (tags: Record<string, string>) => toTileFeature(pitch(rectangle(30, 18), { leisure: 'pitch', ...tags }))?.properties.kind;
  assert.equal(tile({ sport: 'basketball', surface: 'concrete' }), 'pitch-hard');
  assert.equal(tile({ sport: 'tennis', surface: 'clay' }), 'pitch-clay');
  assert.equal(tile({ sport: 'tennis' }), 'pitch');
});
