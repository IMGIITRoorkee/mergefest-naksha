// Turns a landmark's short shape description (scripts/landmarks.ts) into 3D pieces, worked out
// from the building's OpenStreetMap outline. Runs in `npm run update-landmarks`, not in the browser.
//
// 1. frameOf: fit the smallest rectangle around the outline. Its sides are the building's north,
//    east, south and west sides, even when the building is turned a little.
// 2. resolveArea: turn each part's area (a band, a box, a circle, an OSM part...) into a polygon
//    in metres. Every area is cut to the outline, so courtyards (the outline's holes) stay open.
// 3. carve: where two parts overlap in space, the later one in the list wins. The pieces left
//    never share any volume, so nothing flickers or pokes through anything else.
// 4. toFeatures: turn the pieces back into longitude and latitude.
import type { Feature, FeatureCollection, Polygon, Position } from 'geojson';
import { difference, intersection } from 'polyclip-ts';

export type Side = 'north' | 'east' | 'south' | 'west';
export type Corner = 'north-east' | 'south-east' | 'south-west' | 'north-west';
export type Axis = 'north-south' | 'east-west';
export type Tone = 'white' | 'pink' | 'grey' | 'sandstone' | 'red-sandstone' | 'terracotta' | 'green' | 'glass';

export type Area =
  | { kind: 'all' }
  | { kind: 'box'; side: Side; width: number; depth: number; from: number; at: At }
  | { kind: 'round'; side: Side; diameter: number; from: number; at: At }
  | { kind: 'circle'; diameter: number; east: number; north: number }
  | { kind: 'corner'; corner: Corner; size: number }
  | { kind: 'post'; side: Side; at: number; inset: number; size: number }
  | { kind: 'rim'; width: number }
  | { kind: 'osm'; osm: string }
  | { kind: 'within'; area: Area; inside: Area }
  | { kind: 'tier'; area: Area; shape: 'dome' | Axis; fraction: number };

export interface Part {
  area: Area;
  base?: number; // metres above the ground where the part starts (0 if left out)
  height: number; // metres above the ground where it ends
  tone?: Tone; // the landmark's tone if left out
  empty?: boolean; // open space, e.g. under a porch: it wins like any part but draws nothing
}

export interface Landmark {
  osm: string; // the building's outline: way/… or relation/…
  name: string;
  height: number; // height of everything no part covers
  tone: Tone;
  parts: Part[]; // later parts win where they overlap
}

export interface PieceProperties {
  osm: string;
  base: number;
  height: number;
  tone: Tone;
}

export type Piece = Feature<Polygon, PieceProperties>;

// The area helpers used in scripts/landmarks.ts. Lengths are in metres. A side is the side of the
// rectangle fitted around the outline, so `from` is measured from that rectangle's edge, and `at`
// moves an area along the side: towards the east on a north or south side, towards the north on
// an east or west side.

// The whole outline.
export const all = (): Area => ({ kind: 'all' });

// A strip `depth` metres deep along the whole of one side, starting `from` metres in.
export const band = (side: Side, depth: number, from = 0): Area =>
  ({ kind: 'box', side, width: WHOLE_SIDE, depth, from, at: 0 });

// A rectangle against one side: `width` along the side, `depth` into the building.
export const box = (side: Side, { width, depth, from = 0, at = 0 }: Place & { width: number; depth: number }): Area =>
  ({ kind: 'box', side, width, depth, from, at });

// A circle, placed like a box whose width and depth are its diameter.
export const round = (side: Side, { diameter, from = 0, at = 0 }: Place & { diameter: number }): Area =>
  ({ kind: 'round', side, diameter, from, at });

// A circle around the middle of the fitted rectangle, moved `east` and `north` metres.
export const circle = (diameter: number, { east = 0, north = 0 } = {}): Area => ({ kind: 'circle', diameter, east, north });

// The part of `area` that is also inside `inside`.
export const within = (area: Area, inside: Area): Area => ({ kind: 'within', area, inside });

// A square in one corner of the fitted rectangle.
export const corner = (corner: Corner, size: number): Area => ({ kind: 'corner', corner, size });

// A strip `width` metres wide just inside every edge, courtyards included: a parapet.
export const rim = (width: number): Area => ({ kind: 'rim', width });

// The outline of a building:part in OpenStreetMap, such as a roof drawn on its own.
export const osmPart = (osm: string): Area => ({ kind: 'osm', osm });

// How far along its side an area sits: metres from the middle of the side (towards the east or
// the north), or the name of one end, to sit flush with that end and reach out past it.
export type At = number | Side;

interface Place {
  from?: number;
  at?: At;
}

interface Rise {
  base: number;
  top: number;
  steps?: number;
  tone?: Tone;
}

// A dome over an area: rings stacked from `base` to `top`, smaller towards the top.
export function dome(area: Area, rise: Rise): Part[] {
  return tiers(area, 'dome', rise);
}

// A barrel vault running `along` the given direction: strips stacked from `base` to `top`,
// narrower towards the top.
export function vault(area: Area, rise: Rise & { along: Axis }): Part[] {
  return tiers(area, rise.along, rise);
}

// The same parts, but only where they are inside `area`, in another tone. Listed after the
// parts, this recolours one end of a vault without changing its shape.
export function paint(parts: Part[], area: Area, tone: Tone): Part[] {
  return parts.map((part) => ({ ...part, area: within(part.area, area), tone }));
}

// A row of `count` square columns, `size` metres wide, spread over `span` metres along one side.
// Each stands `inset` metres in from the wall it faces, so the row follows a curved or slanted wall.
export function columns(
  side: Side,
  { count, span, size, height, inset = 0.3, at = 0, tone }:
    { count: number; span: number; size: number; height: number; inset?: number; at?: number; tone?: Tone },
): Part[] {
  return Array.from({ length: count }, (_, i) => ({
    area: { kind: 'post', side, size, inset, at: at - span / 2 + (count > 1 ? (span * i) / (count - 1) : span / 2) },
    height,
    tone,
  }));
}

// Tier k of n covers sqrt(1 - (k/n)²) of the area's width, the profile of a circle.
function tiers(area: Area, shape: 'dome' | Axis, { base, top, steps = 6, tone }: Rise): Part[] {
  return Array.from({ length: steps }, (_, k) => ({
    area: { kind: 'tier', area, shape, fraction: Math.sqrt(1 - (k / steps) ** 2) },
    base: base + ((top - base) * k) / steps,
    height: base + ((top - base) * (k + 1)) / steps,
    tone,
  }));
}

// Checks one entry of the list and throws an error naming the landmark and part.
export function checkLandmark(landmark: Landmark): void {
  const problem = (message: string) => new Error(`${landmark.name} (${landmark.osm}): ${message}`);
  if (!OSM_AREA.test(landmark.osm)) throw problem('osm must look like way/123 or relation/123');
  if (!(landmark.height > 0 && landmark.height <= MAX_HEIGHT)) {
    throw problem(`height must be above 0 and at most ${MAX_HEIGHT} m`);
  }
  landmark.parts.forEach((part, i) => {
    const base = part.base ?? 0;
    if (!(base >= 0 && part.height > base && part.height <= MAX_HEIGHT)) {
      throw problem(`part ${i + 1} must have 0 ≤ base < height ≤ ${MAX_HEIGHT} m`);
    }
  });
}

// Works out every landmark's pieces from the saved outlines. A landmark without a saved outline
// is left out with a warning, so the plain building stays on the map.
export function buildModels(landmarks: Landmark[], outlines: FeatureCollection) {
  const byOsm = new Map<string, Position[][][]>();
  for (const feature of outlines.features) {
    const osm = String(feature.properties?.osm);
    if (feature.geometry.type === 'Polygon') byOsm.set(osm, [feature.geometry.coordinates]);
    if (feature.geometry.type === 'MultiPolygon') byOsm.set(osm, feature.geometry.coordinates);
  }
  const pieces: Piece[] = [];
  const warnings: string[] = [];
  for (const landmark of landmarks) {
    checkLandmark(landmark);
    const outline = byOsm.get(landmark.osm);
    if (!outline) {
      warnings.push(`${landmark.name} (${landmark.osm}) has no saved outline, so it has no model.`);
      continue;
    }
    try {
      pieces.push(...modelOf(landmark, outline, byOsm, warnings));
    } catch (error) {
      throw new Error(`${landmark.name} (${landmark.osm}): ${(error as Error).message}`);
    }
  }
  return { pieces, warnings };
}

// One landmark: its frame, its parts' areas, then the carved pieces in longitude and latitude.
function modelOf(landmark: Landmark, outline: Position[][][], byOsm: Map<string, Position[][][]>, warnings: string[]): Piece[] {
  const frame = frameOf(outline);
  const shape = toFrame(frame, outline);
  const walls: Part = { area: all(), height: landmark.height };
  const parts = [walls, ...landmark.parts].map((part, i) => {
    const cut = resolveArea(part.area, frame, shape, byOsm);
    const area = intersection(shape, cut);
    if (i > 0 && areaOf(area) < MIN_AREA) warnings.push(`${landmark.name}: part ${i} is outside the building.`);
    return { ...part, base: part.base ?? 0, tone: part.tone ?? landmark.tone, shape: area, cut };
  });
  return carve(parts).flatMap(({ part, base, height, shape }) =>
    toFeatures(frame, shape, { osm: landmark.osm, base, height, tone: part.tone }));
}

// Where two parts overlap in space, the later one wins. The height is cut into slabs at every
// part's base and top. In each slab, a part keeps its area minus the areas of later parts in that
// slab. Slabs where a part keeps the same area are joined into one piece.
//
// `shape` is a part's area cut to the outline; `cut` is the same area before that. Taking away
// the uncut area gives the same result, but its edges cross the outline instead of running along
// it, which polyclip-ts handles far more reliably.
function carve<T extends { base: number; height: number; empty?: boolean; shape: Shape; cut: Shape }>(parts: T[]) {
  const levels = [...new Set(parts.flatMap((part) => [part.base, part.height]))].sort((a, b) => a - b);
  const overlaps = parts.map((a) => parts.map((b) => areaOf(intersection(a.shape, b.shape)) >= MIN_AREA));
  const pieces: { part: T; base: number; height: number; shape: Shape }[] = [];
  parts.forEach((part, i) => {
    if (part.empty || areaOf(part.shape) < MIN_AREA) return;
    const kept = new Map<string, Shape>(); // the area left, by which later parts win
    let run: { shape: Shape; base: number } | undefined;
    const finish = (top: number) => {
      if (run && areaOf(run.shape) >= MIN_AREA) pieces.push({ part, base: run.base, height: top, shape: run.shape });
      run = undefined;
    };
    for (let k = 0; k + 1 < levels.length; k++) {
      const [bottom, top] = [levels[k]!, levels[k + 1]!];
      if (part.base > bottom || part.height < top) {
        finish(bottom);
        continue;
      }
      const winners = parts.filter((later, j) => j > i && later.base <= bottom && later.height >= top && overlaps[i]![j]);
      const key = winners.map((later) => parts.indexOf(later)).join(',');
      if (!kept.has(key)) kept.set(key, winners.length ? difference(part.shape, ...winners.map((w) => w.cut)) : part.shape);
      const shape = kept.get(key)!;
      if (run && JSON.stringify(run.shape) !== JSON.stringify(shape)) finish(bottom);
      run ??= { shape, base: bottom };
    }
    finish(levels.at(-1)!);
  });
  return pieces;
}

// Polygons in metres: [x east, y north] in the building's turned frame.
type XY = [number, number];
export type Shape = XY[][][];

export interface Frame {
  lon0: number;
  lat0: number;
  kx: number; // metres per degree of longitude here
  ky: number; // metres per degree of latitude
  cos: number;
  sin: number;
  min: XY; // the fitted rectangle, in the frame
  max: XY;
}

// The smallest rectangle around the outer rings, found by trying each edge of their convex hull.
// It is turned by less than 45°, so its top side is the one facing most nearly north.
export function frameOf(outline: Position[][][]): Frame {
  const outer = outline.flatMap((polygon) => polygon[0] ?? []);
  const lons = outer.map((p) => p[0]!);
  const lats = outer.map((p) => p[1]!);
  const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
  const ky = (EARTH_RADIUS * Math.PI) / 180;
  const kx = ky * Math.cos((lat0 * Math.PI) / 180);
  const hull = convexHull(outer.map(([lon, lat]): XY => [(lon! - lon0) * kx, (lat! - lat0) * ky]));
  let best: Frame | undefined;
  let bestArea = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length]!;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const turn = angle - (Math.PI / 2) * Math.round(angle / (Math.PI / 2));
    const frame = { lon0, lat0, kx, ky, cos: Math.cos(turn), sin: Math.sin(turn), min: [0, 0] as XY, max: [0, 0] as XY };
    const turned = hull.map((p) => rotate(frame, p));
    frame.min = [Math.min(...turned.map((p) => p[0])), Math.min(...turned.map((p) => p[1]))];
    frame.max = [Math.max(...turned.map((p) => p[0])), Math.max(...turned.map((p) => p[1]))];
    const area = (frame.max[0] - frame.min[0]) * (frame.max[1] - frame.min[1]);
    if (area < bestArea - 1e-9) [best, bestArea] = [frame, area];
  });
  if (!best) throw new Error('the outline has no area');
  return best;
}

// The outline (or any polygons) in the frame, in metres.
export function toFrame(frame: Frame, polygons: Position[][][]): Shape {
  return polygons.map((polygon) => polygon.map((ring) =>
    ring.map(([lon, lat]) => rotate(frame, [(lon! - frame.lon0) * frame.kx, (lat! - frame.lat0) * frame.ky]))));
}

// Back from the frame to longitude and latitude.
export function fromFrame(frame: Frame, [x, y]: XY): Position {
  const east = x * frame.cos - y * frame.sin;
  const north = x * frame.sin + y * frame.cos;
  return [frame.lon0 + east / frame.kx, frame.lat0 + north / frame.ky];
}

function rotate(frame: Frame, [east, north]: XY): XY {
  return [east * frame.cos + north * frame.sin, -east * frame.sin + north * frame.cos];
}

// An area as polygons in the frame. The caller cuts it to the outline.
function resolveArea(area: Area, frame: Frame, outline: Shape, byOsm: Map<string, Position[][][]>): Shape {
  const [[x0, y0], [x1, y1]] = [frame.min, frame.max];
  switch (area.kind) {
    case 'all':
      return outline;
    case 'box':
      return boxShape(frame, area.side, area.width, area.depth, area.from, area.at);
    case 'round':
      return ellipse(boundsOf(boxShape(frame, area.side, area.diameter, area.diameter, area.from, area.at)), 1);
    case 'circle': {
      const [x, y] = [(x0 + x1) / 2 + area.east, (y0 + y1) / 2 + area.north];
      const r = area.diameter / 2;
      return ellipse([[x - r, y - r], [x + r, y + r]], 1);
    }
    case 'corner': {
      // Like a box against a side, it reaches out past both sides of its corner.
      const [north, east] = area.corner.split('-');
      const [left, right] = east === 'east' ? [x1 - area.size, x1 + WHOLE_SIDE] : [x0 - WHOLE_SIDE, x0 + area.size];
      const [bottom, top] = north === 'north' ? [y1 - area.size, y1 + WHOLE_SIDE] : [y0 - WHOLE_SIDE, y0 + area.size];
      return rect(left, bottom, right, top);
    }
    case 'post':
      return postShape(frame, outline, area.side, area.at, area.inset, area.size);
    case 'rim':
      // Everything less than `width` from a wall, and everything outside: like a box against a
      // side, it reaches past the walls, so its edges never run along them.
      return difference(rect(x0 - WHOLE_SIDE, y0 - WHOLE_SIDE, x1 + WHOLE_SIDE, y1 + WHOLE_SIDE), shrink(outline, area.width));
    case 'osm': {
      const part = byOsm.get(area.osm);
      if (!part) throw new Error(`${area.osm} has no saved outline: run npm run update-landmarks`);
      return toFrame(frame, part);
    }
    case 'within':
      return intersection(resolveArea(area.area, frame, outline, byOsm), resolveArea(area.inside, frame, outline, byOsm));
    case 'tier': {
      const whole = intersection(outline, resolveArea(area.area, frame, outline, byOsm));
      const bounds = boundsOf(whole);
      if (area.shape === 'dome') return intersection(whole, ellipse(bounds, area.fraction));
      const [[a0, b0], [a1, b1]] = bounds;
      const half = area.shape === 'north-south' ? ((a1 - a0) / 2) * area.fraction : ((b1 - b0) / 2) * area.fraction;
      const strip = area.shape === 'north-south'
        ? rect((a0 + a1) / 2 - half, b0, (a0 + a1) / 2 + half, b1)
        : rect(a0, (b0 + b1) / 2 - half, a1, (b0 + b1) / 2 + half);
      return intersection(whole, strip);
    }
  }
}

// A rectangle against one side of the frame: `width` along it, `depth` inwards, `from` metres in.
// One right against the side (`from` 0), or flush with an end, also reaches out past it: walls are
// rarely quite straight, and without that a sliver of wall could be left standing in front of it.
function boxShape(frame: Frame, side: Side, width: number, depth: number, from: number, at: At): Shape {
  const [[x0, y0], [x1, y1]] = [frame.min, frame.max];
  const past = from === 0 ? WHOLE_SIDE : 0;
  const alongX = side === 'north' || side === 'south';
  const [a0, a1] = along(at, width, alongX ? [x0, x1] : [y0, y1], alongX ? ['west', 'east'] : ['south', 'north'], side);
  switch (side) {
    case 'north': return rect(a0, y1 - from - depth, a1, y1 - from + past);
    case 'south': return rect(a0, y0 + from - past, a1, y0 + from + depth);
    case 'east': return rect(x1 - from - depth, a0, x1 - from + past, a1);
    case 'west': return rect(x0 + from - past, a0, x0 + from + depth, a1);
  }
}

// Where an area of `width` metres starts and ends along its side.
function along(at: At, width: number, [low, high]: [number, number], ends: [Side, Side], side: Side): [number, number] {
  if (at === ends[0]) return [low - WHOLE_SIDE, low + width];
  if (at === ends[1]) return [high - width, high + WHOLE_SIDE];
  if (typeof at === 'number') return [(low + high) / 2 + at - width / 2, (low + high) / 2 + at + width / 2];
  throw new Error(`at: '${at}' is not an end of the ${side} side`);
}

// A square post on the line that runs straight in from `side` at `at`: `inset` metres in from
// the first wall that line meets. Nothing if the line misses the building.
function postShape(frame: Frame, outline: Shape, side: Side, at: number, inset: number, size: number): Shape {
  const [[x0, y0], [x1, y1]] = [frame.min, frame.max];
  const across = side === 'north' || side === 'south'; // the line runs north-south
  const line = across ? (x0 + x1) / 2 + at : (y0 + y1) / 2 + at;
  // Where the line crosses each wall, measured along the line (y for a north-south line, x otherwise).
  const crossings = outline.flat().flatMap((ring) => ring.slice(1).flatMap((end, i) => {
    const start = ring[i]!;
    const [a, b] = across ? [start[0], end[0]] : [start[1], end[1]];
    if ((a - line) * (b - line) > 0 || a === b) return [];
    const t = (line - a) / (b - a);
    return [across ? start[1] + t * (end[1] - start[1]) : start[0] + t * (end[0] - start[0])];
  }));
  if (crossings.length === 0) return [];
  const half = size / 2;
  const middle = side === 'north' || side === 'east' ? Math.max(...crossings) - inset - half : Math.min(...crossings) + inset + half;
  return across
    ? rect(line - half, middle - half, line + half, middle + half)
    : rect(middle - half, line - half, middle + half, line + half);
}

// What is left of the outline after moving every edge `width` metres inwards. A point stays if
// it is still inside the outline when moved `width` metres in any of 8 directions.
function shrink(outline: Shape, width: number): Shape {
  const moved = Array.from({ length: 8 }, (_, k): Shape => {
    const [dx, dy] = [width * Math.cos((k * Math.PI) / 4), width * Math.sin((k * Math.PI) / 4)];
    return outline.map((polygon) => polygon.map((ring) => ring.map(([x, y]): XY => [x + dx, y + dy])));
  });
  return intersection(outline, ...moved);
}

function rect(x0: number, y0: number, x1: number, y1: number): Shape {
  return [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]];
}

// The ellipse that fits in `bounds`, shrunk to `fraction` of its size around the centre.
function ellipse([[x0, y0], [x1, y1]]: [XY, XY], fraction: number): Shape {
  const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, ((x1 - x0) / 2) * fraction, ((y1 - y0) / 2) * fraction];
  const ring = Array.from({ length: CIRCLE_POINTS }, (_, k): XY => {
    const angle = (2 * Math.PI * k) / CIRCLE_POINTS;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  });
  return [[[...ring, ring[0]!]]];
}

function boundsOf(shape: Shape): [XY, XY] {
  const points = shape.flatMap((polygon) => polygon[0] ?? []);
  return [
    [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))],
    [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))],
  ];
}

// Area in square metres: outer rings count, holes are taken away.
export function areaOf(shape: Shape): number {
  return shape.reduce((sum, polygon) =>
    sum + polygon.reduce((part, ring, i) => part + (i === 0 ? 1 : -1) * Math.abs(ringArea(ring)), 0), 0);
}

function ringArea(ring: XY[]): number {
  let twice = 0;
  for (let i = 0; i + 1 < ring.length; i++) twice += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
  return twice / 2;
}

// Andrew's monotone chain.
function convexHull(points: XY[]): XY[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: XY[]) => list.reduce<XY[]>((hull, p) => {
    while (hull.length >= 2 && cross(hull.at(-2)!, hull.at(-1)!, p) <= 0) hull.pop();
    hull.push(p);
    return hull;
  }, []);
  const lower = half(sorted);
  const upper = half([...sorted].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// One GeoJSON polygon per piece of `shape`, rounded to 8 decimals (about 1 mm).
function toFeatures(frame: Frame, shape: Shape, properties: PieceProperties): Piece[] {
  return shape.flatMap((polygon) => {
    if (areaOf([polygon]) < MIN_AREA) return [];
    const rings = polygon.map((ring) => withoutSpikes(ring)
      .map((p) => fromFrame(frame, p).map((n) => Math.round(n * 1e8) / 1e8))
      .filter((p, i, list) => i === 0 || p[0] !== list[i - 1]![0] || p[1] !== list[i - 1]![1]))
      .filter((ring) => ring.length >= 4);
    if (rings.length === 0) return [];
    return [{ type: 'Feature' as const, properties: { ...properties }, geometry: { type: 'Polygon' as const, coordinates: rings } }];
  });
}

// polyclip-ts can leave a zero-width spike where two shapes share an edge only to the last few
// digits: the ring runs on along the edge and then straight back. Those corners are dropped.
function withoutSpikes(ring: XY[]): XY[] {
  const points = ring.slice(0, -1);
  for (let i = 0; i < points.length && points.length > 3; i++) {
    const [a, b, c] = [points.at(i - 1)!, points[i]!, points[(i + 1) % points.length]!];
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
    const backwards = ux * vx + uy * vy < 0;
    const straight = Math.abs(ux * vy - uy * vx) <= SPIKE * Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (backwards && straight) {
      points.splice(i, 1);
      i = -1; // look again from the start: dropping one corner can expose another
    }
  }
  return [...points, points[0]!];
}

const SPIKE = 1e-3; // a turn back within 0.06° of straight
const EARTH_RADIUS = 6_371_008.8;
const WHOLE_SIDE = 10_000;
const CIRCLE_POINTS = 32;
const MIN_AREA = 0.01; // m²: anything smaller is a sliver left by clipping
const MAX_HEIGHT = 60; // m: taller than anything on campus, so a typo fails
const OSM_AREA = /^(way|relation)\/[1-9][0-9]*$/;
