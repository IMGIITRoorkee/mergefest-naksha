import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import type { LngLat } from '../src/campus.ts';
import { CAMPUS_BOUNDARY, distanceMeters, distanceToCampusBoundary, isInsideCampus } from '../src/campus.ts';
import type { Place, PlaceCollection } from '../src/places.ts';
import type { WalkwaysData } from '../src/walk-graph.ts';
import { lookup } from './osm-lookup.ts';
import { parseOsmRef, type OsmElement, type OsmRef } from './osm-place.ts';

const USER_AGENT = 'Naksha-walkways/1.0 (https://github.com/IMGIITRoorkee/mergefest-naksha)';
const EDGE_MARGIN_METERS = 50;
const BBOX_MARGIN_METERS = 75;
const CAMPUS_TOUCH_TOLERANCE_METERS = 0.25;
const SAMPLE_SPACING_METERS = 2;
const WALKABLE_HIGHWAYS = new Set([
  'footway', 'path', 'pedestrian', 'steps', 'living_street', 'residential', 'service',
  'unclassified', 'track', 'cycleway', 'tertiary', 'secondary', 'primary',
]);

export type WalkEdge = [from: number, to: number, steps: 0 | 1, direction: -1 | 0 | 1];

type OSMNode = Extract<OsmElement, { type: 'node' }>;
type OSMWay = Extract<OsmElement, { type: 'way' }>;

function refKey(type: string, id: number): string {
  return `${type}/${id}`;
}

function pedestrianAccess(tags: Record<string, string> | undefined, allowPrivate = false): boolean {
  if (!tags) return true;
  const foot = tags.foot?.toLowerCase();
  if (foot === 'no' || foot === 'private') return false;
  if (foot === 'yes' || foot === 'designated' || foot === 'permissive') return true;
  const access = tags.access?.toLowerCase();
  return access !== 'no' && (access !== 'private' || allowPrivate);
}

function touchesCampus(way: OSMWay, nodes: ReadonlyMap<number, OSMNode>): boolean {
  return way.nodes.some(id => {
    const node = nodes.get(id);
    if (!node) return false;
    const point: LngLat = [node.lon, node.lat];
    return isInsideCampus(point) || distanceToCampusBoundary(point) <= CAMPUS_TOUCH_TOLERANCE_METERS;
  });
}

function isWalkableWay(way: OSMWay, nodes: ReadonlyMap<number, OSMNode>): boolean {
  return !!way.tags?.highway
    && WALKABLE_HIGHWAYS.has(way.tags.highway)
    && way.tags.area !== 'yes'
    && pedestrianAccess(way.tags, way.tags.access?.toLowerCase() === 'private' && touchesCampus(way, nodes));
}

function oneWayFoot(tags: Record<string, string> | undefined): -1 | 0 | 1 {
  const value = tags?.['oneway:foot']?.toLowerCase();
  if (value === '-1' || value === 'reverse') return -1;
  if (value === 'yes' || value === '1' || value === 'true') return 1;
  return 0;
}

function withinNetworkArea(point: LngLat): boolean {
  return isInsideCampus(point) || distanceToCampusBoundary(point) <= EDGE_MARGIN_METERS;
}

function interpolate(a: LngLat, b: LngLat, t: number): LngLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function includedIntervals(a: LngLat, b: LngLat): [number, number][] {
  const length = distanceMeters(a, b);
  const count = Math.max(1, Math.ceil(length / SAMPLE_SPACING_METERS));
  const included = (t: number) => withinNetworkArea(interpolate(a, b, t));
  const bisect = (outside: number, inside: number): number => {
    for (let i = 0; i < 24; i++) {
      const middle = (outside + inside) / 2;
      if (included(middle) === included(outside)) outside = middle;
      else inside = middle;
    }
    return (outside + inside) / 2;
  };
  const intervals: [number, number][] = [];
  let start: number | undefined = included(0) ? 0 : undefined;
  for (let i = 1; i <= count; i++) {
    const before = (i - 1) / count;
    const after = i / count;
    const beforeIncluded = included(before);
    const afterIncluded = included(after);
    if (beforeIncluded === afterIncluded) continue;
    const crossing = bisect(beforeIncluded ? after : before, beforeIncluded ? before : after);
    if (beforeIncluded) {
      intervals.push([start!, crossing]);
      start = undefined;
    } else {
      start = crossing;
    }
  }
  if (start !== undefined) intervals.push([start, 1]);
  return intervals;
}

function validNode(node: OSMNode): boolean {
  return Number.isFinite(node.lon) && Number.isFinite(node.lat)
    && Math.abs(node.lon) <= 180 && Math.abs(node.lat) <= 90;
}

function buildingRefs(places: readonly Place[]): Map<string, string[]> {
  return new Map(places.map(({ properties }) => {
    const refs = properties.buildings ?? (properties.osm ? [properties.osm] : []);
    return [properties.id, refs.filter(ref => /^(way|relation)\//.test(ref))];
  }));
}

function refParts(raw: string): OsmRef {
  return parseOsmRef(raw);
}

function buildingWayIds(ref: string, elements: ReadonlyMap<string, OsmElement>): number[] {
  const parsed = refParts(ref);
  const feature = elements.get(parsed.canonical);
  if (!feature || feature.type === 'node') return [];
  if (feature.type === 'way') {
    return feature.tags?.building && feature.tags.building !== 'no' ? [feature.id] : [];
  }
  if (feature.tags?.building === undefined || feature.tags.building === 'no') return [];
  return (feature.members ?? [])
    .filter(member => member.type === 'way' && (member.role === 'outer' || member.role === 'inner'))
    .map(member => member.ref);
}

/** Converts OSM elements to the compact network format without network or filesystem access. */
export function buildWalkways(elements: readonly OsmElement[], places: readonly Place[]): WalkwaysData {
  const byRef = new Map(elements.map(element => [refKey(element.type, element.id), element]));
  const sourceNodes = new Map<number, OSMNode>();
  const blockedBarriers = new Set<number>();
  for (const element of elements) {
    if (element.type !== 'node') continue;
    if (!validNode(element)) throw new Error(`Invalid coordinates for node/${element.id}`);
    sourceNodes.set(element.id, element);
    if (element.tags?.barrier) {
      const point: LngLat = [element.lon, element.lat];
      const atCampusGate = isInsideCampus(point)
        || distanceToCampusBoundary(point) <= CAMPUS_TOUCH_TOLERANCE_METERS;
      if (!pedestrianAccess(element.tags, element.tags.access?.toLowerCase() === 'private' && atCampusGate)) {
        blockedBarriers.add(element.id);
      }
    }
  }

  const nodes: LngLat[] = [];
  const nodeIndexes = new Map<string, number>();
  const index = (key: string, point: LngLat): number => {
    const found = nodeIndexes.get(key);
    if (found !== undefined) return found;
    const next = nodes.length;
    nodes.push(point);
    nodeIndexes.set(key, next);
    return next;
  };
  const sourceIndex = (id: number): number => {
    const node = sourceNodes.get(id);
    if (!node) throw new Error(`OSM node/${id} is missing from the response`);
    return index(`osm/${id}`, [node.lon, node.lat]);
  };

  const edges: WalkEdge[] = [];
  const walkableWays = elements.filter((element): element is OSMWay =>
    element.type === 'way' && isWalkableWay(element, sourceNodes));
  for (const way of walkableWays) {
    for (let segment = 1; segment < way.nodes.length; segment++) {
      const fromId = way.nodes[segment - 1]!;
      const toId = way.nodes[segment]!;
      if (blockedBarriers.has(fromId) || blockedBarriers.has(toId)) continue;
      const aNode = sourceNodes.get(fromId);
      const bNode = sourceNodes.get(toId);
      if (!aNode || !bNode) throw new Error(`OSM way/${way.id} references a missing node`);
      const a: LngLat = [aNode.lon, aNode.lat];
      const b: LngLat = [bNode.lon, bNode.lat];
      for (const [start, end] of includedIntervals(a, b)) {
        if (end - start < 1e-9) continue;
        const from = start === 0 ? sourceIndex(fromId) : index(`clip/${way.id}/${segment}/${start}`, interpolate(a, b, start));
        const to = end === 1 ? sourceIndex(toId) : index(`clip/${way.id}/${segment}/${end}`, interpolate(a, b, end));
        if (from !== to) edges.push([from, to, way.tags?.highway === 'steps' ? 1 : 0, oneWayFoot(way.tags)]);
      }
    }
  }

  const refsByPlace = buildingRefs(places);
  const outlines: Record<string, number[][]> = {};
  const buildingNodes = new Map<string, Set<number>>();
  for (const [placeId, refs] of refsByPlace) {
    const rings: number[][] = [];
    const outlineNodes = new Set<number>();
    for (const ref of refs) {
      for (const wayId of buildingWayIds(ref, byRef)) {
        const way = byRef.get(`way/${wayId}`);
        if (way?.type !== 'way' || way.nodes.length < 2) continue;
        const ring = way.nodes.map(sourceIndex);
        rings.push(ring);
        for (const id of way.nodes) outlineNodes.add(id);
      }
    }
    if (rings.length) outlines[placeId] = rings;
    buildingNodes.set(placeId, outlineNodes);
  }

  const entrances: Record<string, number[]> = {};
  for (const place of places) {
    const outlineNodes = buildingNodes.get(place.properties.id)!;
    const mapped = elements.filter((element): element is OSMNode => element.type === 'node'
      && typeof element.tags?.entrance === 'string'
      && !['no', 'exit', 'emergency'].includes(element.tags.entrance)
      && element.tags.access !== 'no' && element.tags.access !== 'private'
      && outlineNodes.has(element.id));
    if (mapped.length) entrances[place.properties.id] = [...new Set(mapped.map(node => sourceIndex(node.id)))];
  }

  return { nodes, edges, entrances, outlines };
}

function boundsWithMargin(points: readonly LngLat[], margin: number): [number, number, number, number] {
  const latitudes = points.map(([, lat]) => lat);
  const longitudes = points.map(([lng]) => lng);
  const middle = (Math.min(...latitudes) + Math.max(...latitudes)) / 2 * Math.PI / 180;
  const latMargin = margin / 111_320;
  const lonMargin = margin / (111_320 * Math.cos(middle));
  return [
    Math.min(...longitudes) - lonMargin, Math.min(...latitudes) - latMargin,
    Math.max(...longitudes) + lonMargin, Math.max(...latitudes) + latMargin,
  ];
}

function parseMapResponse(value: unknown): OsmElement[] {
  if (typeof value !== 'object' || value === null || !Array.isArray((value as { elements?: unknown }).elements)) {
    throw new Error('OpenStreetMap map response did not contain an elements list');
  }
  if ('remark' in value) throw new Error(`OpenStreetMap returned an incomplete map response: ${String((value as { remark: unknown }).remark)}`);
  const elements = (value as { elements: unknown[] }).elements as OsmElement[];
  const seen = new Set<string>();
  for (const element of elements) {
    if (!element || !['node', 'way', 'relation'].includes(element.type) || !Number.isSafeInteger(element.id) || element.id <= 0) {
      throw new Error('OpenStreetMap map response contained an invalid element');
    }
    const key = refKey(element.type, element.id);
    if (seen.has(key)) throw new Error(`OpenStreetMap map response repeated ${key}`);
    seen.add(key);
    if (element.type === 'node' && !validNode(element)) throw new Error(`Invalid coordinates for node/${element.id}`);
    if (element.type === 'way' && (!Array.isArray(element.nodes) || element.nodes.length < 2)) {
      throw new Error(`Invalid node list for way/${element.id}`);
    }
    if (element.type === 'relation' && element.members !== undefined && !Array.isArray(element.members)) {
      throw new Error(`Invalid member list for relation/${element.id}`);
    }
  }
  for (const element of elements) {
    if (element.type === 'way') {
      for (const id of element.nodes) {
        if (!seen.has(`node/${id}`)) throw new Error(`OpenStreetMap map response is missing node/${id} from way/${element.id}`);
      }
    }
  }
  return elements;
}

/** Fetches the bounding-box map and full referenced building outlines from the OSM API. */
export async function fetchWalkways(request: typeof fetch = fetch): Promise<{ elements: OsmElement[]; places: Place[] }> {
  const placesData = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8')) as PlaceCollection;
  const bbox = boundsWithMargin(CAMPUS_BOUNDARY, BBOX_MARGIN_METERS);
  const response = await request(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox.join(',')}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`OpenStreetMap map request failed (HTTP ${response.status})`);
  const mapElements = parseMapResponse(await response.json());
  const refs = [...new Set([...buildingRefs(placesData.features).values()].flat())].map(parseOsmRef);
  const { elements: referenced } = refs.length ? await lookup(refs, request) : { elements: new Map<string, OsmElement | null>() };
  const combined = new Map(mapElements.map(element => [refKey(element.type, element.id), element]));
  for (const [key, element] of referenced) if (element) combined.set(key, element);
  return { elements: [...combined.values()], places: placesData.features };
}

function largestComponents(data: WalkwaysData): number[] {
  const adjacency = new Map<number, Set<number>>();
  for (const [from, to] of data.edges) {
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    if (!adjacency.has(to)) adjacency.set(to, new Set());
    adjacency.get(from)!.add(to);
    adjacency.get(to)!.add(from);
  }
  const visited = new Set<number>();
  const sizes: number[] = [];
  for (const start of adjacency.keys()) {
    if (visited.has(start)) continue;
    let size = 0;
    const pending = [start];
    visited.add(start);
    while (pending.length) {
      const node = pending.pop()!;
      size++;
      for (const next of adjacency.get(node)!) {
        if (visited.has(next)) continue;
        visited.add(next);
        pending.push(next);
      }
    }
    sizes.push(size);
  }
  return sizes.sort((a, b) => b - a).slice(0, 5);
}

export async function updateWalkways(): Promise<void> {
  const { elements, places } = await fetchWalkways();
  const data = buildWalkways(elements, places);
  const json = `${JSON.stringify(data)}\n`;
  const output = new URL('../data/walkways.json', import.meta.url);
  writeFileSync(output, json);
  const networkNodeIndexes = new Set(data.edges.flatMap(([from, to]) => [from, to]));
  const outside = places.filter(place =>
    !isInsideCampus(place.geometry.coordinates)
    && distanceToCampusBoundary(place.geometry.coordinates) > EDGE_MARGIN_METERS,
  );
  const sourceNodes = new Map(
    elements.filter((element): element is OSMNode => element.type === 'node').map(node => [node.id, node]),
  );
  const byType = new Map(elements.filter((element): element is OSMWay =>
    element.type === 'way' && isWalkableWay(element, sourceNodes))
    .map(way => [way.id, way]));
  console.log(`Saved data/walkways.json from OpenStreetMap.`);
  console.log(`Candidate walkable ways: ${byType.size}; saved coordinates: ${data.nodes.length}; network nodes: ${networkNodeIndexes.size}; edges: ${data.edges.length}.`);
  console.log(`Largest weak components (nodes): ${largestComponents(data).join(', ') || 'none'}.`);
  console.log(`Mapped entrances: ${Object.values(data.entrances).reduce((sum, list) => sum + list.length, 0)}.`);
  if (outside.length) {
    console.warn(`Outside the 50 m campus network margin (review route coverage): ${outside.map(place => place.properties.id).join(', ')}.`);
  }
  const bytes = Buffer.byteLength(json);
  const compressed = gzipSync(json, { level: 9 }).length;
  console.log(`File size: ${bytes} bytes; gzip: ${compressed} bytes.`);
  if (bytes >= 500_000) throw new Error(`walkways.json is ${bytes} bytes; it must stay well under 500 KB`);
}

if (import.meta.main) await updateWalkways();
