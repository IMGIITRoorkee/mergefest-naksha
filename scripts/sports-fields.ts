// Markings for sports fields and lanes for running tracks, worked out from
// their OpenStreetMap outlines when the tiles are built.
//
// Each outline is fitted with the smallest rectangle around it. Markings are
// drawn at their standard size in the middle of that rectangle, turned to its
// long side. A field whose outline isn't close to a rectangle, or is too small
// or too big for its sport, is left plain and reported instead.
import type { Feature, LineString, Polygon, Position } from 'geojson';

/** A point in metres, x along the long side of the field, from its centre. */
type Point = [number, number];
type Line = Point[];

const METERS_PER_DEGREE = 111_320;

/** The smallest rectangle around a shape, in metres. */
export interface FittedRectangle {
  /** Centre, as [longitude, latitude]. */
  center: Position;
  /** The long side, and the short one. */
  length: number;
  width: number;
  /** Direction of the long side, in radians anticlockwise from east. */
  angle: number;
  /** How much of the rectangle the shape fills, from 0 to 1. */
  fill: number;
}

/** Projects [longitude, latitude] to metres around [origin], and back. */
function localFrame(origin: Position) {
  const xScale = METERS_PER_DEGREE * Math.cos((origin[1]! * Math.PI) / 180);
  return {
    toLocal: ([lng, lat]: Position): Point => [(lng! - origin[0]!) * xScale, (lat! - origin[1]!) * METERS_PER_DEGREE],
    toLngLat: ([x, y]: Point): Position => [origin[0]! + x / xScale, origin[1]! + y / METERS_PER_DEGREE],
  };
}

function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0) hull.pop();
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function shoelaceArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!;
    const [x2, y2] = ring[(i + 1) % ring.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

/**
 * The smallest rectangle around [ring] (a closed or open line of
 * [longitude, latitude] points). One side of the smallest rectangle always
 * lies along a side of the convex hull, so only those directions are tried.
 */
export function fitRectangle(ring: Position[]): FittedRectangle | undefined {
  if (ring.length < 3) return undefined;
  const origin: Position = [
    ring.reduce((sum, p) => sum + p[0]!, 0) / ring.length,
    ring.reduce((sum, p) => sum + p[1]!, 0) / ring.length,
  ];
  const frame = localFrame(origin);
  const points = ring.map(frame.toLocal);
  const hull = convexHull(points);
  if (hull.length < 3) return undefined;

  let best: { area: number; angle: number; u: [number, number]; v: [number, number] } | undefined;
  for (let i = 0; i < hull.length; i++) {
    const [x1, y1] = hull[i]!;
    const [x2, y2] = hull[(i + 1) % hull.length]!;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * cos + y * sin;
      const v = -x * sin + y * cos;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, angle, u: [minU, maxU], v: [minV, maxV] };
  }
  const { area, u, v } = best!;
  let { angle } = best!;
  let length = u[1] - u[0];
  let width = v[1] - v[0];
  const cu = (u[0] + u[1]) / 2;
  const cv = (v[0] + v[1]) / 2;
  const centerLocal: Point = [cu * Math.cos(angle) - cv * Math.sin(angle), cu * Math.sin(angle) + cv * Math.cos(angle)];
  if (width > length) {
    [length, width] = [width, length];
    angle += Math.PI / 2;
  }
  // Keep the angle in [0, π): a field has no front or back.
  angle = ((angle % Math.PI) + Math.PI) % Math.PI;
  return { center: frame.toLngLat(centerLocal), length, width, angle, fill: area ? shoelaceArea(points) / area : 0 };
}

// --- Drawing helpers, in metres from the centre of the court -------------

function rect(halfLength: number, halfWidth: number, dx = 0): Line {
  return [
    [dx - halfLength, -halfWidth], [dx + halfLength, -halfWidth],
    [dx + halfLength, halfWidth], [dx - halfLength, halfWidth], [dx - halfLength, -halfWidth],
  ];
}

function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 24): Line {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Point;
  });
}

const circle = (cx: number, cy: number, r: number) => arc(cx, cy, r, 0, 2 * Math.PI, 36);

/** [rightEnd]'s lines, and the same lines mirrored for the left end. */
function bothEnds(rightEnd: Line[]): Line[] {
  return [...rightEnd, ...rightEnd.map((line) => line.map(([x, y]) => [-x, y] as Point))];
}

/** Standard sizes from the sports' rules, in metres, and how to draw them. */
export interface Sport {
  length: number;
  width: number;
  /** How much room around the court the outline can have, on each side. */
  maxRunOff: number;
  lines: () => Line[];
}

export const SPORTS: Record<string, Sport> = {
  // FIFA Laws of the Game: 105 × 68 m for international matches.
  soccer: {
    length: 105, width: 68, maxRunOff: 12,
    lines: () => [
      rect(52.5, 34), [[0, -34], [0, 34]], circle(0, 0, 9.15),
      ...bothEnds([
        [[52.5, -20.16], [36, -20.16], [36, 20.16], [52.5, 20.16]],
        [[52.5, -9.16], [47, -9.16], [47, 9.16], [52.5, 9.16]],
        // The part of a 9.15 m circle round the penalty mark (11 m out) that
        // is outside the penalty area.
        arc(41.5, 0, 9.15, Math.PI - Math.acos(5.5 / 9.15), Math.PI + Math.acos(5.5 / 9.15), 12),
      ]),
    ],
  },
  // FIH rules: 91.4 × 55 m, 23 m lines, shooting circles of 14.63 m round
  // points 1.83 m either side of the middle of the goal.
  field_hockey: {
    length: 91.4, width: 55, maxRunOff: 8,
    lines: () => [
      rect(45.7, 27.5), [[0, -27.5], [0, 27.5]],
      ...bothEnds([
        [[22.85, -27.5], [22.85, 27.5]],
        [...arc(45.7, -1.83, 14.63, -Math.PI / 2, -Math.PI, 12), ...arc(45.7, 1.83, 14.63, Math.PI, Math.PI / 2, 12)],
      ]),
    ],
  },
  // A cricket ground has no fixed size: draw the 22-yard pitch in the middle
  // with its creases, and the 30-yard circle when the ground is big enough.
  cricket: {
    length: 20.12, width: 3.05, maxRunOff: 90,
    lines: () => [
      rect(10.06, 1.525),
      ...bothEnds([[[8.84, -1.83], [8.84, 1.83]], [[10.06, -1.32], [10.06, 1.32]]]),
    ],
  },
  // FIBA: 28 × 15 m, three-point line 6.75 m from the basket (6.6 m along the
  // sides), key 5.8 × 4.9 m, circles of 1.8 m.
  basketball: {
    length: 28, width: 15, maxRunOff: 10,
    lines: () => {
      const basket = 14 - 1.575;
      const reach = Math.asin(6.6 / 6.75);
      return [
        rect(14, 7.5), [[0, -7.5], [0, 7.5]], circle(0, 0, 1.8),
        ...bothEnds([
          [[14, -2.45], [8.2, -2.45], [8.2, 2.45], [14, 2.45]],
          arc(8.2, 0, 1.8, Math.PI / 2, 1.5 * Math.PI, 12),
          [[14, 6.6], ...arc(basket, 0, 6.75, Math.PI - reach, Math.PI + reach, 20), [14, -6.6]],
        ]),
      ];
    },
  },
  // FIVB: 18 × 9 m, attack lines 3 m from the centre line. Campus outlines
  // take in the whole hard surface around the court, up to 44 m long.
  volleyball: {
    length: 18, width: 9, maxRunOff: 13,
    lines: () => [rect(9, 4.5), [[0, -4.5], [0, 4.5]], ...bothEnds([[[3, -4.5], [3, 4.5]]])],
  },
  // ITF: 23.77 × 10.97 m doubles, 8.23 m singles, service lines 6.40 m from the net.
  tennis: {
    length: 23.77, width: 10.97, maxRunOff: 10,
    lines: () => [
      rect(11.885, 5.485), [[0, -5.485], [0, 5.485]],
      [[-11.885, -4.115], [11.885, -4.115]], [[-11.885, 4.115], [11.885, 4.115]],
      [[-6.4, 0], [6.4, 0]], ...bothEnds([[[6.4, -4.115], [6.4, 4.115]]]),
    ],
  },
  // BWF: 13.4 × 6.1 m doubles, 5.18 m singles, short service line 1.98 m from
  // the net, doubles long service line 0.76 m inside the back.
  badminton: {
    length: 13.4, width: 6.1, maxRunOff: 4,
    lines: () => [
      rect(6.7, 3.05), [[0, -3.05], [0, 3.05]],
      [[-6.7, -2.59], [6.7, -2.59]], [[-6.7, 2.59], [6.7, 2.59]],
      ...bothEnds([[[1.98, -3.05], [1.98, 3.05]], [[5.94, -3.05], [5.94, 3.05]], [[1.98, 0], [6.7, 0]]]),
    ],
  },
};

/** OSM's `sport=football` is ambiguous; on an Indian campus it means soccer. */
const SPORT_ALIASES: Record<string, string> = { football: 'soccer', hockey: 'field_hockey' };

/** The 30-yard (27.43 m) circle of a cricket ground, around the pitch. */
function cricketCircle(): Line[] {
  return [[...arc(10.06, 0, 27.43, -Math.PI / 2, Math.PI / 2, 18), ...arc(-10.06, 0, 27.43, Math.PI / 2, 1.5 * Math.PI, 18), [10.06, -27.43]]];
}

// --- Running tracks --------------------------------------------------------

const LANE_WIDTH = 1.22;

/**
 * Lane lines of a track fitted to [box]: two straights joined by half
 * circles, the outer edge touching the box. Returns one closed line per lane
 * edge, from the outside in.
 */
export function trackLanes(box: { length: number; width: number }, lanes: number): Line[] {
  const outerRadius = box.width / 2;
  const straight = box.length - box.width;
  return Array.from({ length: lanes + 1 }, (_, k) => {
    const r = outerRadius - k * LANE_WIDTH;
    const h = straight / 2;
    return [
      ...arc(h, 0, r, -Math.PI / 2, Math.PI / 2, 24),
      ...arc(-h, 0, r, Math.PI / 2, 1.5 * Math.PI, 24),
      [h, -r] as Point,
    ];
  });
}

// --- Putting it together -----------------------------------------------------

export interface SkippedField {
  osm: string;
  what: string;
  reason: string;
}

function place(lines: Line[], box: FittedRectangle): Position[][] {
  const frame = localFrame(box.center);
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  return lines.map((line) => line.map(([x, y]) => frame.toLngLat([x * cos - y * sin, x * sin + y * cos])));
}

const round = (n: number) => n.toFixed(1);

/** How far a court marking may sit outside its outline: lines drawn on its edge. */
const EDGE_TOLERANCE = 0.2;

/**
 * How far a track's lanes may sit outside its outline. Tracks are usually
 * mapped as a line traced along the track, with few points on the bends, not
 * around its outer edge, so the outer lanes can be a few metres out.
 */
const TRACK_TOLERANCE = 3;

function distanceToSegment([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = dx || dy ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

/**
 * The first point of [lines] that is outside [ring] by more than
 * [tolerance] metres, as its distance, or undefined if all are inside.
 * The fitted rectangle only says the outline is roughly a rectangle, so this
 * checks the outline itself, e.g. a court with a corner cut off.
 */
export function pointOutside(lines: Position[][], ring: Position[], tolerance = EDGE_TOLERANCE): number | undefined {
  const frame = localFrame(ring[0]!);
  const outline = ring.map(frame.toLocal);
  for (const line of lines) {
    for (const position of line) {
      const point = frame.toLocal(position);
      let inside = false;
      let nearest = Infinity;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [xi, yi] = outline[i]!;
        const [xj, yj] = outline[j]!;
        if ((yi > point[1]) !== (yj > point[1]) && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
        nearest = Math.min(nearest, distanceToSegment(point, outline[j]!, outline[i]!));
      }
      if (!inside && nearest > tolerance) return nearest;
    }
  }
  return undefined;
}

/**
 * How much to shrink [sport]'s markings to fit [box]: 1 when they fit as they
 * are. Outlines traced from aerial photos are often a little off, so a field
 * up to 5% smaller than the rules gets slightly smaller markings.
 */
export function markingScale(sport: Sport, box: FittedRectangle): number {
  return Math.min(1, box.length / sport.length, box.width / sport.width);
}

/** Why a field of [box] can't hold [sport], or undefined if it can. */
export function misfit(sport: Sport, box: FittedRectangle, minFill = 0.9): string | undefined {
  const size = `${round(box.length)} × ${round(box.width)} m`;
  if (box.fill < minFill) return `outline isn't a rectangle (${Math.round(box.fill * 100)}% of its box)`;
  if (markingScale(sport, box) < 0.95) {
    return `${size} is too small for a ${sport.length} × ${sport.width} m court`;
  }
  if (box.length > sport.length + 2 * sport.maxRunOff || box.width > sport.width + 2 * sport.maxRunOff) {
    return `${size} is too big for one ${sport.length} × ${sport.width} m court`;
  }
  return undefined;
}

function outerRing(feature: Feature): Position[] | undefined {
  const { geometry } = feature;
  if (geometry.type === 'Polygon') return geometry.coordinates[0];
  if (geometry.type === 'MultiPolygon' && geometry.coordinates.length === 1) return geometry.coordinates[0]![0];
  if (geometry.type === 'LineString') return geometry.coordinates;
  return undefined;
}

type MarkingFeature = Feature<LineString | Polygon, { kind: string; osm: string }> & { tippecanoe: { layer: string } };

/**
 * Markings for every pitch and track in [features] (as exported by Osmium,
 * with `@type` and `@id`), and the ones left plain with the reason why.
 */
export function sportsMarkings(features: Feature[]): { markings: MarkingFeature[]; skipped: SkippedField[] } {
  const markings: MarkingFeature[] = [];
  const skipped: SkippedField[] = [];
  const seen = new Set<string>();
  for (const feature of features) {
    const tags = (feature.properties ?? {}) as Record<string, string>;
    const osm = `${tags['@type']}/${tags['@id']}`;
    const isPitch = tags.leisure === 'pitch';
    const isTrack = tags.leisure === 'track' && (!tags.sport || ['running', 'athletics'].includes(tags.sport));
    if ((!isPitch && !isTrack) || seen.has(osm)) continue;
    const ring = outerRing(feature);
    const box = ring && fitRectangle(ring);
    if (!box) continue;
    seen.add(osm);
    const add = (kind: string, what: string, lines: Line[], tolerance?: number) => {
      const placed = place(lines, box);
      const outside = pointOutside(placed, ring, tolerance);
      if (outside !== undefined) {
        skipped.push({ osm, what, reason: `markings would cross the outline (${round(outside)} m outside it)` });
        return;
      }
      for (const coordinates of placed) {
        markings.push({ type: 'Feature', tippecanoe: { layer: 'marking' }, geometry: { type: 'LineString', coordinates }, properties: { kind, osm } });
      }
    };

    if (isTrack) {
      const lanes = Math.min(Math.max(Number.parseInt(tags.lanes ?? '', 10) || 6, 1), 10);
      const ratio = box.length / box.width;
      // A standard 400 m track's box is about 1.9 times as long as it is wide.
      if (ratio < 1.5 || ratio > 2.4 || box.fill < 0.75 || box.fill > 0.95) {
        skipped.push({ osm, what: 'running track', reason: `outline doesn't look like a track (${round(box.length)} × ${round(box.width)} m, fills ${Math.round(box.fill * 100)}% of its box)` });
        continue;
      }
      add('lane', 'running track', trackLanes(box, lanes), TRACK_TOLERANCE);
      continue;
    }

    const sportName = SPORT_ALIASES[tags.sport ?? ''] ?? tags.sport ?? '';
    const sport = SPORTS[sportName];
    if (!sport) {
      if (!tags.sport) skipped.push({ osm, what: 'pitch', reason: 'no `sport` tag' });
      continue;
    }
    // A cricket ground is round or oval, so only the pitch has to fit.
    const reason = misfit(sport, box, sportName === 'cricket' ? 0 : 0.9);
    if (reason) {
      skipped.push({ osm, what: sportName, reason });
      continue;
    }
    const scale = markingScale(sport, box);
    const lines = sport.lines().map((line) => line.map(([x, y]) => [x * scale, y * scale] as Point));
    if (sportName === 'cricket' && box.width >= 2 * 27.43 + 4 && box.length >= 2 * (27.43 + 10.06) + 4) lines.push(...cricketCircle());
    add(sportName, sportName, lines);
  }
  return { markings, skipped };
}

/** The surface class used to colour a pitch: grass, clay or hard, from OSM's `surface`. */
export function pitchSurface(surface: string | undefined): 'grass' | 'clay' | 'hard' | undefined {
  if (!surface) return undefined;
  if (['grass', 'artificial_turf'].includes(surface)) return 'grass';
  if (['clay', 'dirt', 'earth', 'ground', 'sand', 'gravel', 'fine_gravel'].includes(surface)) return 'clay';
  if (['asphalt', 'concrete', 'paved', 'acrylic', 'tartan', 'rubber', 'paving_stones', 'wood', 'hard'].includes(surface)) return 'hard';
  return undefined;
}
