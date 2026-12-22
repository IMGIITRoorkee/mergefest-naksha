import { CAMPUS_BOUNDS } from './campus.ts';

// Local metres from the top left. A constant longitude scale is enough for
// the campus, and lets the background and place dots use the same coordinates.
const { west, east, north, south } = CAMPUS_BOUNDS;
const metresPerDegree = 111_320;
const longitudeScale = metresPerDegree * Math.cos((north + south) / 2 * Math.PI / 180);

export function projectCampusPoint(lng: number, lat: number): [number, number] {
  return [Math.round((lng - west) * longitudeScale), Math.round((north - lat) * metresPerDegree)];
}

export const [campusWidth, campusHeight] = projectCampusPoint(east, south);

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

export interface OverviewMarker<T = unknown, P extends { properties: { category: string } } = { properties: { id: string; category: string; name: string } }> {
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
): M[] {
  const visible: M[] = [];
  for (const marker of markers) {
    const shown = filters.isEnabled(marker.place.properties.category as never);
    marker.visible = shown;
    marker.dot.hidden = !shown;
    if (marker.dot.style) marker.dot.style.display = shown ? '' : 'none';
    if (shown) visible.push(marker);
  }
  return visible;
}
