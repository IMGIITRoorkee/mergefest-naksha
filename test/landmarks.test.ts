import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { FeatureCollection, Position } from 'geojson';
import { difference, intersection, union } from 'polyclip-ts';
import {
  areaOf, box, buildModels, checkLandmark, frameOf, toFrame, type Landmark, type Piece, type Shape,
} from '../scripts/landmark-shapes.ts';
import { LANDMARKS } from '../scripts/landmarks.ts';
import { MODELS_FILE, fetchOutlines, outlineFrom, outlineRefs, readOutlines } from '../scripts/update-landmarks.ts';
import type { OsmElement } from '../scripts/osm-place.ts';

const outlines = readOutlines();
const { pieces, warnings } = buildModels(LANDMARKS, outlines);

// Coordinates are rounded to about 1 mm, so an edge may move by up to that much. A piece may then
// stick out of its outline, or into its neighbour, by a sliver 1 mm wide along its edges.
const slack = (...shapes: Shape[]) => 0.001 * Math.min(...shapes.map(perimeterOf)) + 0.001; // m²

function polygonsOf(osm: string): Position[][][] {
  const geometry = outlines.features.find((feature) => feature.properties?.osm === osm)!.geometry;
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  throw new Error(`${osm} is not an area`);
}

// Each landmark's outline and pieces, in metres in the building's own frame.
const models = LANDMARKS.map((landmark) => {
  const polygons = polygonsOf(landmark.osm);
  const frame = frameOf(polygons);
  const own = pieces.filter((piece) => piece.properties.osm === landmark.osm);
  return {
    landmark,
    outline: toFrame(frame, polygons),
    pieces: own.map((piece) => ({ ...piece.properties, shape: toFrame(frame, [piece.geometry.coordinates]) })),
  };
});

test('every landmark in the list gets a model, without warnings', () => {
  assert.deepEqual(warnings, []);
  for (const { landmark, pieces } of models) assert.ok(pieces.length > 0, landmark.name);
});

test('every piece stays inside its building, courtyards included', () => {
  for (const { landmark, outline, pieces } of models) {
    for (const piece of pieces) {
      const outside = areaOf(difference(piece.shape, outline));
      assert.ok(outside < slack(piece.shape), `${landmark.name}: a piece from ${piece.base} to ${piece.height} m sticks out by ${outside.toFixed(3)} m²`);
    }
  }
});

test('heights are positive: every piece starts at or above the ground and ends above its start', () => {
  for (const piece of pieces) {
    const { base, height, osm } = piece.properties;
    assert.ok(base >= 0 && height > base && height <= 60, `${osm}: ${base} to ${height} m`);
  }
});

test('no two pieces of a model share any space, so nothing flickers or pokes through', () => {
  for (const { landmark, pieces } of models) {
    pieces.forEach((a, i) => pieces.slice(i + 1).forEach((b) => {
      if (Math.min(a.height, b.height) <= Math.max(a.base, b.base)) return; // one is above the other
      const shared = areaOf(intersection(a.shape, b.shape));
      assert.ok(shared < slack(a.shape, b.shape),
        `${landmark.name}: ${a.base}–${a.height} m and ${b.base}–${b.height} m overlap by ${shared.toFixed(3)} m²`);
    }));
  }
});

test('seen from above, the pieces cover the whole outline, with no gaps', () => {
  for (const { landmark, outline, pieces } of models) {
    const covered = union(outline, ...pieces.map((piece) => piece.shape));
    const gaps = areaOf(difference(outline, ...pieces.map((piece) => piece.shape)));
    assert.ok(gaps < slack(outline), `${landmark.name}: ${gaps.toFixed(3)} m² of the outline has no piece`);
    assert.ok(Math.abs(areaOf(covered) - areaOf(outline)) < slack(outline), landmark.name);
  }
});

test('the Main Building keeps its courtyard open', () => {
  const main = models.find((model) => model.landmark.osm === 'relation/8255183')!;
  const courtyard: Shape = [[main.outline[0]![1]!.slice().reverse()]];
  assert.ok(areaOf(courtyard) > 3000);
  for (const piece of main.pieces) assert.ok(areaOf(intersection(piece.shape, courtyard)) < slack(piece.shape));
});

test('no piece has a wall thinner than 20 cm, which would show as a fin or flicker', () => {
  for (const { landmark, pieces } of models) {
    for (const piece of pieces) {
      const fin = finIn(piece.shape);
      assert.equal(fin, undefined, `${landmark.name}: the piece from ${piece.base} to ${piece.height} m is ${fin?.width.toFixed(2)} m thin for ${fin?.length.toFixed(1)} m`);
    }
  }
});

test('a dome is rings that get smaller towards the top', () => {
  const main = models.find((model) => model.landmark.osm === 'relation/8255183')!;
  const rings = main.pieces.filter((piece) => piece.base >= 15 && piece.height <= 22).sort((a, b) => a.base - b.base);
  assert.equal(rings.length, 6);
  rings.slice(1).forEach((ring, i) => assert.ok(areaOf(ring.shape) < areaOf(rings[i]!.shape)));
});

test('a landmark whose building is missing gets no model and does not stop the others', () => {
  const missing: Landmark = { osm: 'way/1', name: 'Missing building', height: 10, tone: 'grey', parts: [] };
  const result = buildModels([missing, ...LANDMARKS], outlines);
  assert.equal(result.pieces.filter((piece) => piece.properties.osm === 'way/1').length, 0);
  assert.deepEqual(result.pieces, pieces);
  assert.match(result.warnings.join('\n'), /Missing building \(way\/1\) has no saved outline/);
});

test('a part that misses its building is reported and draws nothing', () => {
  const library = LANDMARKS.find((landmark) => landmark.osm === 'way/289730185')!;
  const astray: Landmark = { ...library, parts: [{ area: box('north', { width: 5, depth: 5, from: -50 }), height: 30 }] };
  const result = buildModels([astray], outlines);
  assert.match(result.warnings.join('\n'), /part 1 is outside the building/);
  assert.ok(result.pieces.every((piece) => piece.properties.height === library.height));
});

test('the list is checked for impossible heights and malformed ids', () => {
  const good: Landmark = { osm: 'way/2', name: 'Test', height: 10, tone: 'grey', parts: [] };
  assert.doesNotThrow(() => checkLandmark(good));
  assert.throws(() => checkLandmark({ ...good, height: 0 }), /height must be above 0/);
  assert.throws(() => checkLandmark({ ...good, osm: 'node/2' }), /osm must look like/);
  assert.throws(() => checkLandmark({ ...good, parts: [{ area: box('north', { width: 1, depth: 1 }), base: 5, height: 5 }] }),
    /part 1 must have 0 ≤ base < height/);
  assert.throws(() => checkLandmark({ ...good, parts: [{ area: box('north', { width: 1, depth: 1 }), height: 90 }] }),
    /part 1 must have/);
});

test('sides follow the building even when it is turned', () => {
  // A made-up 30 × 10 m block turned 20° anticlockwise, with a 20 m tower on its north side.
  const turn = (20 * Math.PI) / 180;
  const [lon0, lat0] = [77.89, 29.866];
  const ky = (6_371_008.8 * Math.PI) / 180; // metres per degree, as in landmark-shapes.ts
  const kx = ky * Math.cos((lat0 * Math.PI) / 180);
  const ring = [[-15, -5], [15, -5], [15, 5], [-15, 5], [-15, -5]].map(([x, y]) =>
    [lon0 + (x! * Math.cos(turn) - y! * Math.sin(turn)) / kx, lat0 + (x! * Math.sin(turn) + y! * Math.cos(turn)) / ky]);
  const block: FeatureCollection = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { osm: 'way/3' }, geometry: { type: 'Polygon', coordinates: [ring] } }],
  };
  const frame = frameOf([[ring]]);
  assert.ok(Math.abs(frame.max[0] - frame.min[0] - 30) < 0.01 && Math.abs(frame.max[1] - frame.min[1] - 10) < 0.01);
  const tower = buildModels([{ osm: 'way/3', name: 'Block', height: 8, tone: 'grey',
    parts: [{ area: box('north', { width: 4, depth: 2 }), height: 20 }] }], block)
    .pieces.find((piece) => piece.properties.height === 20)!;
  const [x, y] = centreOf(toFrame(frame, [tower.geometry.coordinates]));
  assert.ok(Math.abs(x) < 0.01 && Math.abs(y - 4) < 0.01, `tower centre ${x}, ${y}`);
});

test('the saved pieces are exactly what the list and the saved outlines give', () => {
  const saved = JSON.parse(readFileSync(MODELS_FILE, 'utf8')) as FeatureCollection;
  assert.deepEqual(saved.features as Piece[], pieces,
    'data/landmark-models.json is out of date: run npm run update-landmarks -- --offline');
});

test('every outline the list needs is saved', () => {
  const saved = new Set(outlines.features.map((feature) => feature.properties?.osm));
  for (const ref of outlineRefs(LANDMARKS)) assert.ok(saved.has(ref), `${ref}: run npm run update-landmarks`);
});

const fixtures: OsmElement[] = ['node', 'way', 'relation'].flatMap((type) =>
  JSON.parse(readFileSync(new URL(`./fixtures/osm-${type}.json`, import.meta.url), 'utf8')).elements);

test('an OpenStreetMap multipolygon becomes an outline with its courtyard as a hole', async () => {
  const fetched = await fetchOutlines(['relation/8255183'], async (input) => {
    const url = new URL(String(input));
    const [type, values] = [...url.searchParams][0]!;
    const ids = values.split(',').map(Number);
    return Response.json({ elements: fixtures.filter((e) => `${e.type}s` === type && ids.includes(e.id)) });
  });
  const outline = fetched.features[0]!;
  assert.equal(outline.properties?.osm, 'relation/8255183');
  assert.equal(outline.geometry.type, 'Polygon');
  const [outer, hole] = outline.geometry.coordinates as Position[][];
  assert.ok(signedArea(outer!) > 0, 'outer ring anticlockwise');
  assert.ok(signedArea(hole!) < 0, 'courtyard clockwise');
});

test('a building deleted from OpenStreetMap is reported by name', () => {
  assert.throws(() => outlineFrom('way/289730185', new Map([['way/289730185', null]])), /way\/289730185 is not in OpenStreetMap/);
});

// A place where two edges of a shape run back alongside each other, less than 20 cm apart, for
// more than 1 m: a wall that thin is a fin. Opposite sides of a column or a parapet are further apart.
function finIn(shape: Shape): { width: number; length: number } | undefined {
  const edges = shape.flat().flatMap((ring) => ring.slice(1).map((end, i) => [ring[i]!, end] as const));
  for (const [i, [p, q]] of edges.entries()) {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 1) continue;
    const [ux, uy] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
    for (const [r, t] of edges.slice(i + 1)) {
      const other = Math.hypot(t[0] - r[0], t[1] - r[1]);
      if (other < 1 || ((t[0] - r[0]) * ux + (t[1] - r[1]) * uy) / other > -0.98) continue; // not running back
      const along = [r, t].map((v) => (v[0] - p[0]) * ux + (v[1] - p[1]) * uy);
      const overlap = Math.min(length, Math.max(...along)) - Math.max(0, Math.min(...along));
      const width = Math.max(...[r, t].map((v) => Math.abs((v[0] - p[0]) * uy - (v[1] - p[1]) * ux)));
      if (overlap > 1 && width < 0.2) return { width, length: overlap };
    }
  }
  return undefined;
}

function perimeterOf(shape: Shape): number {
  return shape.flat().reduce((sum, ring) =>
    sum + ring.slice(1).reduce((length, p, i) => length + Math.hypot(p[0] - ring[i]![0], p[1] - ring[i]![1]), 0), 0);
}

function centreOf(shape: Shape): [number, number] {
  const points = shape[0]![0]!.slice(0, -1);
  return [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
}

function signedArea(ring: Position[]): number {
  let twice = 0;
  for (let i = 0; i + 1 < ring.length; i++) twice += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
  return twice / 2;
}
