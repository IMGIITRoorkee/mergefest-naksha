import { isInsideCampus, type LngLat } from './campus.ts';

export type Outline =
  | { type: 'Polygon'; coordinates: LngLat[][] }
  | { type: 'MultiPolygon'; coordinates: LngLat[][][] };

export interface MappedBuilding {
  osm: string;
  name: string;
  geometry: Outline;
}

export function polygons(geometry: Outline): LngLat[][][] {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function validRing(ring: LngLat[]): boolean {
  if (!Array.isArray(ring) || ring.length < 4) return false;
  if (!ring.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && isInsideCampus(p))) return false;
  const first = ring[0]!;
  const last = ring.at(-1)!;
  return first[0] === last[0] && first[1] === last[1];
}

export function isMappedBuilding(value: unknown): value is MappedBuilding {
  if (!value || typeof value !== 'object') return false;
  const { osm, name, geometry } = value as Partial<MappedBuilding>;
  if (typeof osm !== 'string' || !/^(way|relation)\/[1-9]\d*$/.test(osm)) return false;
  if (typeof name !== 'string' || !name.trim()) return false;
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return false;
  const parts = polygons(geometry);
  return Array.isArray(parts) && parts.length > 0 &&
    parts.every(part => Array.isArray(part) && part.length > 0 && part.every(validRing));
}

export function parseBuildings(data: unknown): MappedBuilding[] {
  if (!Array.isArray(data) || !data.length || !data.every(isMappedBuilding)) {
    throw new Error('Empty or invalid buildings.json');
  }
  if (new Set(data.map(b => b.osm)).size !== data.length) throw new Error('Duplicate OSM ID in buildings.json');
  return data;
}
