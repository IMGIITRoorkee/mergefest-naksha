import { CAMPUS_BOUNDS, type LngLat } from './campus.ts';

// Local metres from the top left. A constant longitude scale is enough for
// the campus, and lets the background and place dots use the same coordinates.
const { west, east, north, south } = CAMPUS_BOUNDS;
const metresPerDegree = 111_320;
const longitudeScale = metresPerDegree * Math.cos((north + south) / 2 * Math.PI / 180);

export function projectCampusPoint(lng: number, lat: number): [number, number] {
  return [Math.round((lng - west) * longitudeScale), Math.round((north - lat) * metresPerDegree)];
}

export function unprojectCampusPoint(x: number, y: number): LngLat {
  return [west + x / longitudeScale, north - y / metresPerDegree];
}

export const [campusWidth, campusHeight] = projectCampusPoint(east, south);

export function isInOverview(x: number, y: number): boolean {
  return x >= 0 && x <= campusWidth && y >= 0 && y <= campusHeight;
}

/** Keep 100 m of the 200 m campus margin for gates. Centre any axis that fits in full. */
export function overviewView(width: number, height: number, zoom: number, x: number, y: number) {
  const scale = Math.min(width / (campusWidth - 200), height / (campusHeight - 200)) * zoom;
  const w = width / scale;
  const h = height / scale;
  function limit(center: number, size: number, span: number) {
    if (zoom === 1 || span >= size) return size / 2;
    return Math.max(span / 2, Math.min(size - span / 2, center));
  }
  return { scale, w, h, x: limit(x, campusWidth, w), y: limit(y, campusHeight, h) };
}

/** Pick the closest centre within 18 screen pixels, even when touch targets overlap. */
export function nearestDot<T extends { x: number; y: number }>(
  dots: T[], point: { x: number; y: number }, scale: number,
): T | undefined {
  let nearest: T | undefined;
  let distance = 18 / scale;
  for (const dot of dots) {
    const d = Math.hypot(point.x - dot.x, point.y - dot.y);
    if (d < distance) {
      nearest = dot;
      distance = d;
    }
  }
  return nearest;
}

export interface OverviewRoad<R = unknown> {
  road: R;
  points: ReadonlyArray<readonly [number, number]>;
}

function pointToSegmentDistance(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Return road closures within `radiusPx` of `point`, keeping overlapping stretches within `overlapMarginPx` of the closest. */
export function nearestRoads<R>(
  roads: readonly OverviewRoad<R>[],
  point: { x: number; y: number },
  scale: number,
  radiusPx = 12,
  overlapMarginPx = 6,
): R[] {
  if (!(scale > 0)) return [];
  const maxDistance = radiusPx / scale;
  const hits: Array<{ road: R; distance: number; order: number }> = [];
  for (const [order, entry] of roads.entries()) {
    let best = Infinity;
    for (let i = 1; i < entry.points.length; i++) {
      const a = entry.points[i - 1]!;
      const b = entry.points[i]!;
      const d = pointToSegmentDistance(point.x, point.y, a[0], a[1], b[0], b[1]);
      if (d < best) best = d;
    }
    if (best <= maxDistance) hits.push({ road: entry.road, distance: best, order });
  }
  if (!hits.length) return [];
  const minDistance = hits.reduce((min, hit) => Math.min(min, hit.distance), Infinity);
  const overlapLimit = minDistance + overlapMarginPx / scale;
  return hits
    .filter((hit) => hit.distance <= overlapLimit)
    .sort((a, b) => a.distance - b.distance || a.order - b.order)
    .map((hit) => hit.road);
}

export type OverviewTap<T, R = never> =
  | { type: 'drop'; point: LngLat }
  | { type: 'place'; dot: T }
  | { type: 'road'; roads: R[] };

/** In drop mode every tap drops a pin; otherwise place dots take priority over closed roads. */
export function resolveOverviewTap<T extends { x: number; y: number }, R = never>(
  dots: T[],
  point: { x: number; y: number },
  scale: number,
  dropMode: boolean,
  roads: readonly OverviewRoad<R>[] = [],
  roadRadiusPx = 12,
): OverviewTap<T, R> | undefined {
  if (dropMode) return { type: 'drop', point: unprojectCampusPoint(point.x, point.y) };
  const dot = nearestDot(dots, point, scale);
  if (dot) return { type: 'place', dot };
  const hits = nearestRoads(roads, point, scale, roadRadiusPx);
  return hits.length ? { type: 'road', roads: hits } : undefined;
}

export interface OverviewMarker<T = unknown, P extends { properties: { category?: string } } = { properties: { id: string; category?: string; name: string } }> {
  place: P;
  dot: T;
  x: number;
  y: number;
  visible: boolean;
}

/** Returns the selected marker only when its category is currently visible. */
export function activeOverviewSelection<M extends OverviewMarker>(
  selected: M | undefined,
): M | undefined {
  return selected && selected.visible ? selected : undefined;
}

/** Updates marker visibility from `filters` and returns only the markers currently shown. */
export function syncOverviewMarkers<
  M extends OverviewMarker<{ hidden?: boolean; style?: { display: string } }>,
>(
  markers: readonly M[],
  filters: { isEnabled: (category: never) => boolean },
  openIds?: ReadonlySet<string>,
): M[] {
  const visible: M[] = [];
  for (const marker of markers) {
    const { category } = marker.place.properties;
    const shown = (!category || filters.isEnabled(category as never)) && (!openIds || openIds.has(marker.place.properties.id));
    marker.visible = shown;
    marker.dot.hidden = !shown;
    if (marker.dot.style) marker.dot.style.display = shown ? '' : 'none';
    if (shown) visible.push(marker);
  }
  return visible;
}

/** Highlights markers belonging to `listIds`, dims the rest, and returns visible members. */
export function syncOverviewList<
  M extends OverviewMarker<{ classList?: { toggle: (token: string, force?: boolean) => unknown } }>,
>(
  markers: readonly M[],
  listIds: ReadonlySet<string> | undefined,
): M[] {
  const highlighted: M[] = [];
  const active = Boolean(listIds && listIds.size > 0);
  for (const marker of markers) {
    const inList = active && listIds!.has(marker.place.properties.id);
    marker.dot.classList?.toggle('list-member', inList);
    marker.dot.classList?.toggle('dimmed', active && !inList);
    if (inList && marker.visible) highlighted.push(marker);
  }
  return highlighted;
}
