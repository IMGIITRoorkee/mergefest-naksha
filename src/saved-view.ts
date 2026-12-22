import { MAP_BOUNDS, type LngLat } from './campus.ts';

export interface MapView {
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
}

const SAVED_VIEW = 'naksha.map-view.v1';
export const SAVED_VIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

function isNumberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isWithinMapBounds([lng, lat]: LngLat): boolean {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

export function readSavedView(
  now: number = Date.now(),
  storage: () => ViewStorage = () => localStorage,
): MapView | undefined {
  let data: unknown;
  try {
    data = JSON.parse(storage().getItem(SAVED_VIEW) ?? 'null');
  } catch {
    return undefined;
  }
  if (typeof data !== 'object' || data === null) return undefined;

  const { center, zoom, bearing, pitch, savedAt } = data as Record<string, unknown>;
  if (!Array.isArray(center) || center.length !== 2) return undefined;
  const [lng, lat] = center as unknown[];
  if (!isNumberBetween(lng, -180, 180) || !isNumberBetween(lat, -90, 90)) return undefined;
  if (!isNumberBetween(zoom, 0, 24)) return undefined;
  if (!isNumberBetween(bearing, -180, 180)) return undefined;
  if (!isNumberBetween(pitch, 0, 85)) return undefined;
  if (!isNumberBetween(savedAt, now - SAVED_VIEW_MAX_AGE_MS, now)) return undefined;
  if (!isWithinMapBounds([lng, lat])) return undefined;

  return { center: [lng, lat], zoom, bearing, pitch };
}

export function saveView(
  view: MapView,
  now: number = Date.now(),
  storage: () => ViewStorage = () => localStorage,
): void {
  try {
    storage().setItem(SAVED_VIEW, JSON.stringify({ ...view, savedAt: now }));
  } catch {
  }
}

export function linksToSomething(location: Pick<Location, 'hash' | 'search'>): boolean {
  const hash = location.hash.replace(/^#/, '').trim();
  return hash !== '' || new URLSearchParams(location.search).has('date');
}
