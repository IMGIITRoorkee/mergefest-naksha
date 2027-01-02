import { isInsideCampus, type LngLat } from './campus.ts';
import { en, type Text } from './text-en.ts';
import type { ListedBuilding } from './places.ts';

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

/** Relative positions distinguish nearby outlines without inventing official block names. */
export function buildingRows(matches: MappedBuilding[], text: Text = en) {
  const groups = new Map<string, MappedBuilding[]>();
  for (const building of matches) {
    const group = groups.get(building.name);
    if (group) group.push(building);
    else groups.set(building.name, [building]);
  }
  return [...groups.values()].flatMap((peers) => rowsForName(peers, text));
}

/** A name for each building, with its position when others share the name: "Lab Block, West building". */
export function buildingLabels(buildings: MappedBuilding[]): Map<string, string> {
  return new Map(buildingRows(buildings).map(({ building: { osm, name }, detail }) =>
    [osm, detail === 'Building' ? name : `${name}, ${detail}`]));
}

/** A building as an entry in a list, with its dot in the middle of its outline. */
export function listedBuilding(id: string, name: string, building: MappedBuilding): ListedBuilding {
  return { properties: { id, name }, geometry: { type: 'Point', coordinates: middleOf(building) }, building };
}

function middleOf({ geometry }: MappedBuilding): LngLat {
  const points = polygons(geometry).flatMap(part => part[0]!);
  const middle = (axis: 0 | 1) => {
    const values = points.map(p => p[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return [middle(0), middle(1)];
}

function rowsForName(peers: MappedBuilding[], text: Text) {
  if (peers.length === 1) return [{ building: peers[0]!, detail: text.building }];

  const centres = peers.map(peer => {
    const [x, y] = middleOf(peer);
    return { peer, x, y };
  });
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  const horizontal = spread(centres.map(c => c.x)) > spread(centres.map(c => c.y));
  const axis = horizontal ? 'x' : 'y';
  centres.sort((a, b) => horizontal ? a.x - b.x : b.y - a.y);
  const numbered = peers.length > 3 || new Set(centres.map(c => c[axis])).size !== peers.length;
  return centres.map(({ peer: building }, index) => {
    let detail = text.middleBuilding;
    if (numbered) detail = text.numbered(text.building, index + 1, peers.length);
    else if (index === 0) detail = text.buildingSide(horizontal ? 'west' : 'north');
    else if (index === peers.length - 1) detail = text.buildingSide(horizontal ? 'east' : 'south');
    return { building, detail };
  });
}
