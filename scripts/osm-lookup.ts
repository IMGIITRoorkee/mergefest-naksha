import type { LngLat } from '../src/campus.ts';
import {
  isInsidePolygon, pointToSegmentDistSq, stitchWays,
  type OsmElement, type OsmRef, type OsmType,
} from './osm-place.ts';

const USER_AGENT = 'Naksha-check-osm/1.0 (https://github.com/IMGIITRoorkee/mergefest-naksha)';
const BATCH_SIZE = 500;

// Fetch parents first so all the places share the same way and node batches.
// Only an explicit visible:false is a deletion. A partial response is an error.
export async function lookup(refs: OsmRef[], request = fetch) {
  const pending = { relation: new Set<number>(), way: new Set<number>(), node: new Set<number>() };
  const elements = new Map<string, OsmElement | null>();
  let requests = 0;

  function queue(type: OsmType, id: number) {
    if (!Object.hasOwn(pending, type) || !Number.isSafeInteger(id) || id <= 0) {
      throw new Error('Invalid OSM member');
    }
    if (!elements.has(`${type}/${id}`)) pending[type].add(id);
  }
  for (const ref of refs) queue(ref.type, ref.id);

  for (const type of ['relation', 'way', 'node'] as const) {
    const ids = pending[type];
    while (ids.size) {
      const batch = [...ids].sort((a, b) => a - b).slice(0, BATCH_SIZE);
      const url = `https://api.openstreetmap.org/api/0.6/${type}s.json?${type}s=${batch.join(',')}`;
      const response = await request(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(30_000),
      });
      requests++;
      if (!response.ok) throw new Error(`OSM ${type} lookup failed (HTTP ${response.status})`);
      const data = await response.json();
      if (!Array.isArray(data?.elements)) throw new Error('Invalid OSM response');
      const missing = new Set(batch);
      for (const el of data.elements as (OsmElement & { visible?: boolean })[]) {
        if (el.type !== type || !missing.delete(el.id)) throw new Error('Unexpected OSM element');
        ids.delete(el.id);
        elements.set(`${type}/${el.id}`, el.visible === false ? null : el);
        if (el.visible === false) continue;
        if (el.type === 'relation') {
          for (const member of el.members ?? []) queue(member.type, member.ref);
        } else if (el.type === 'way') {
          for (const id of el.nodes) queue('node', id);
        } else if (!Number.isFinite(el.lon) || !Number.isFinite(el.lat)) {
          throw new Error(`Invalid coordinates for node/${el.id}`);
        }
      }
      if (missing.size) throw new Error(`Incomplete OSM ${type} response`);
    }
  }
  return { elements, requests };
}

// Project this small campus area into metres relative to the dot. Inside a
// building or stadium the distance is zero, even far away from its centre.
export function distanceMetres(
  [lon, lat]: LngLat, feature: OsmElement, elements: Map<string, OsmElement | null>,
): number {
  const metres = Math.PI * 6_371_000 / 180;
  const east = metres * Math.cos(lat * Math.PI / 180);
  const nodes = new Map<number, LngLat>();
  const outer: number[][] = [];
  const inner: number[][] = [];
  const seen = new Set<number>();
  let nearest = Infinity;

  function member(type: OsmType, id: number) {
    const el = elements.get(`${type}/${id}`);
    if (!el) throw new Error(`Missing geometry member ${type}/${id}`);
    return el;
  }

  function visit(el: OsmElement, hole = false) {
    if (el.type === 'node') {
      const x = (el.lon - lon) * east;
      const y = (el.lat - lat) * metres;
      nodes.set(el.id, [x, y]);
      nearest = Math.min(nearest, x * x + y * y);
    } else if (el.type === 'way') {
      (hole ? inner : outer).push(el.nodes);
      for (const id of el.nodes) visit(member('node', id));
    } else if (!seen.has(el.id)) {
      seen.add(el.id);
      for (const m of el.members ?? []) visit(member(m.type, m.ref), hole !== (m.role === 'inner'));
    }
  }
  visit(feature);
  if (!Number.isFinite(nearest)) throw new Error(`No geometry for ${feature.type}/${feature.id}`);

  const boundary = stitchWays(outer, nodes);
  const holes = stitchWays(inner, nodes);
  if (isInsidePolygon([0, 0], boundary.closed, holes.closed)) return 0;
  for (const line of [...boundary.closed, ...boundary.open, ...holes.closed, ...holes.open]) {
    for (let i = 1; i < line.length; i++) {
      nearest = Math.min(nearest, pointToSegmentDistSq(0, 0, ...line[i - 1]!, ...line[i]!));
    }
  }
  return Math.sqrt(nearest);
}
