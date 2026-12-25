import { distanceMeters, type LngLat } from './campus.ts';
import type { RoadClosure } from './closures.ts';
import type { Place } from './places.ts';
import type { WalkGraph, WalkGraphEdge, WalkwaysData } from './walk-graph.ts';

export const MAX_SNAP_DISTANCE_METERS = 100;
export const WALKING_SPEED_KM_PER_HOUR = 4.5;
export const CLOSURE_MATCH_TOLERANCE_METERS = 6;
const CLOSURE_MIN_ALIGNMENT = 0.85;
const CLOSURE_MIN_OVERLAP = 0.65;
const METERS_PER_DEGREE = 111_320;

export type WalkFailureReason = 'place-not-connected' | 'disconnected' | 'blocked-by-closure' | 'same-place';

export type WalkRouteResult =
  | {
    ok: true;
    coordinates: LngLat[];
    connectors: { start: LngLat[]; finish: LngLat[] };
    metres: number;
    walkingMinutes: number;
  }
  | { ok: false; reason: WalkFailureReason };

interface Candidate {
  edge: number;
  fraction: number;
  origin: LngLat;
  point: LngLat;
  metres: number;
}

interface Arc {
  to: number;
  metres: number;
  connector?: { end: 'start' | 'finish'; index: number };
}

interface Parent {
  node: number;
  arc: Arc;
}

interface QueryGraph {
  points: LngLat[];
  adjacency: Arc[][];
  start: number;
  finish: number;
  startCandidates: Candidate[];
  finishCandidates: Candidate[];
}

function localPoint([lng, lat]: LngLat, latitude: number): [number, number] {
  return [
    lng * METERS_PER_DEGREE * Math.cos(latitude * Math.PI / 180),
    lat * METERS_PER_DEGREE,
  ];
}

function fromLocal([x, y]: [number, number], latitude: number): LngLat {
  return [x / (METERS_PER_DEGREE * Math.cos(latitude * Math.PI / 180)), y / METERS_PER_DEGREE];
}

function interpolate(a: LngLat, b: LngLat, fraction: number): LngLat {
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
}

function pointProjection(point: LngLat, a: LngLat, b: LngLat): { fraction: number; point: LngLat; metres: number } {
  const latitude = (point[1] + a[1] + b[1]) / 3;
  const p = localPoint(point, latitude);
  const start = localPoint(a, latitude);
  const end = localPoint(b, latitude);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((p[0] - start[0]) * dx + (p[1] - start[1]) * dy) / lengthSquared));
  const projected = interpolate(a, b, fraction);
  return { fraction, point: projected, metres: distanceMeters(point, projected) };
}

function pointPairOnSegments(
  p: LngLat,
  q: LngLat,
  a: LngLat,
  b: LngLat,
): { first: LngLat; second: LngLat; metres: number } {
  const latitude = (p[1] + q[1] + a[1] + b[1]) / 4;
  const pp = localPoint(p, latitude);
  const qq = localPoint(q, latitude);
  const aa = localPoint(a, latitude);
  const bb = localPoint(b, latitude);
  const dx = qq[0] - pp[0];
  const dy = qq[1] - pp[1];
  const ex = bb[0] - aa[0];
  const ey = bb[1] - aa[1];
  const cross = dx * ey - dy * ex;
  if (cross !== 0) {
    const ax = aa[0] - pp[0];
    const ay = aa[1] - pp[1];
    const firstFraction = (ax * ey - ay * ex) / cross;
    const secondFraction = (ax * dy - ay * dx) / cross;
    if (firstFraction >= 0 && firstFraction <= 1 && secondFraction >= 0 && secondFraction <= 1) {
      const intersection = interpolate(p, q, firstFraction);
      return { first: intersection, second: intersection, metres: 0 };
    }
  }
  const candidates: [LngLat, LngLat][] = [];
  for (const point of [p, q]) {
    const projected = pointProjection(point, a, b).point;
    candidates.push([point, projected]);
  }
  for (const point of [a, b]) {
    const projected = pointProjection(point, p, q).point;
    candidates.push([projected, point]);
  }
  let nearest: [LngLat, LngLat] | undefined;
  let metres = Infinity;
  for (const pair of candidates) {
    const distance = distanceMeters(pair[0], pair[1]);
    if (distance < metres) {
      metres = distance;
      nearest = pair;
    }
  }
  return { first: nearest![0], second: nearest![1], metres };
}

function nearestCandidate(point: LngLat, graph: WalkGraph): Candidate | undefined {
  let nearest: Candidate | undefined;
  for (const edge of graph.edges) {
    const projected = pointProjection(point, graph.nodes[edge.from]!, graph.nodes[edge.to]!);
    if (projected.metres < (nearest?.metres ?? Infinity)) {
      nearest = { edge: edge.id, fraction: projected.fraction, origin: point, point: projected.point, metres: projected.metres };
    }
  }
  return nearest;
}

function nearestOutlineCandidate(rings: number[][], graph: WalkGraph, data: WalkwaysData): Candidate | undefined {
  let nearest: Candidate | undefined;
  for (const edge of graph.edges) {
    const a = graph.nodes[edge.from]!;
    const b = graph.nodes[edge.to]!;
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const start = data.nodes[ring[i - 1]!];
        const end = data.nodes[ring[i]!];
        if (!start || !end) continue;
        const pair = pointPairOnSegments(start, end, a, b);
        if (pair.metres < (nearest?.metres ?? Infinity)) {
          const projected = pointProjection(pair.second, a, b);
          nearest = {
            edge: edge.id, fraction: projected.fraction, origin: pair.first,
            point: projected.point, metres: pair.metres,
          };
        }
      }
    }
  }
  return nearest;
}

function placeSnapCandidates(place: Place, graph: WalkGraph, data: WalkwaysData): Candidate[] {
  const entranceIndexes = data.entrances[place.properties.id] ?? [];
  if (entranceIndexes.length) {
    return entranceIndexes.flatMap(index => {
      const point = data.nodes[index];
      if (!point) throw new Error(`Entrance for ${place.properties.id} references a missing node`);
      const candidate = nearestCandidate(point, graph);
      return candidate ? [candidate] : [];
    });
  }
  const rings = data.outlines[place.properties.id];
  if (rings?.length) {
    const candidate = nearestOutlineCandidate(rings, graph, data);
    return candidate ? [candidate] : [];
  }
  const candidate = nearestCandidate(place.geometry.coordinates, graph);
  return candidate ? [candidate] : [];
}

function placeCandidates(place: Place, graph: WalkGraph, data: WalkwaysData): Candidate[] {
  return placeSnapCandidates(place, graph, data).filter(candidate => candidate.metres <= MAX_SNAP_DISTANCE_METERS);
}

/** Connector distance from the mapped entrances, building outline or place point for each place. */
export function placeSnapDistances(
  graph: WalkGraph,
  data: WalkwaysData,
  places: readonly Place[],
): { id: string; metres: number | null }[] {
  return places.map(place => {
    const distances = placeSnapCandidates(place, graph, data).map(candidate => candidate.metres);
    return { id: place.properties.id, metres: distances.length ? Math.min(...distances) : null };
  });
}

function localVector(a: LngLat, b: LngLat): [number, number] {
  const latitude = (a[1] + b[1]) / 2;
  const start = localPoint(a, latitude);
  const end = localPoint(b, latitude);
  return [end[0] - start[0], end[1] - start[1]];
}

function closureMatchesEdge(edge: WalkGraphEdge, graph: WalkGraph, line: LngLat[]): boolean {
  const a = graph.nodes[edge.from]!;
  const b = graph.nodes[edge.to]!;
  const [ex, ey] = localVector(a, b);
  const edgeLength = distanceMeters(a, b);
  if (edgeLength === 0) return false;
  for (let i = 1; i < line.length; i++) {
    const c = line[i - 1]!;
    const d = line[i]!;
    const [cx, cy] = localVector(c, d);
    const closureLength = distanceMeters(c, d);
    if (closureLength === 0) continue;
    const alignment = Math.abs((ex * cx + ey * cy) / (edgeLength * closureLength));
    if (alignment < CLOSURE_MIN_ALIGNMENT) continue;
    const midpointLatitude = (a[1] + b[1] + c[1] + d[1]) / 4;
    const aa = localPoint(a, midpointLatitude);
    const bb = localPoint(b, midpointLatitude);
    const cc = localPoint(c, midpointLatitude);
    const ux = cx / closureLength;
    const uy = cy / closureLength;
    const perpendicularA = Math.abs((aa[0] - cc[0]) * uy - (aa[1] - cc[1]) * ux);
    const perpendicularB = Math.abs((bb[0] - cc[0]) * uy - (bb[1] - cc[1]) * ux);
    if (Math.max(perpendicularA, perpendicularB) > CLOSURE_MATCH_TOLERANCE_METERS) continue;
    const alongA = (aa[0] - cc[0]) * ux + (aa[1] - cc[1]) * uy;
    const alongB = (bb[0] - cc[0]) * ux + (bb[1] - cc[1]) * uy;
    const overlap = Math.max(0, Math.min(Math.max(alongA, alongB), closureLength) - Math.max(Math.min(alongA, alongB), 0));
    if (overlap / Math.min(edgeLength, closureLength) >= CLOSURE_MIN_OVERLAP) return true;
  }
  return false;
}

function closedEdges(graph: WalkGraph, closures: readonly RoadClosure[], now: number): Set<number> {
  const lines = closures.filter(closure => Date.parse(closure.start) <= now && now < Date.parse(closure.end)).map(closure => closure.line);
  return new Set(graph.edges.filter(edge => lines.some(line => closureMatchesEdge(edge, graph, line))).map(edge => edge.id));
}

class MinHeap {
  private readonly entries: { node: number; distance: number }[] = [];

  push(node: number, distance: number): void {
    const entry = { node, distance };
    this.entries.push(entry);
    let index = this.entries.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.entries[parent]!.distance <= distance) break;
      this.entries[index] = this.entries[parent]!;
      index = parent;
    }
    this.entries[index] = entry;
  }

  pop(): { node: number; distance: number } | undefined {
    const first = this.entries[0];
    const last = this.entries.pop();
    if (!first || !last || this.entries.length === 0) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      if (left >= this.entries.length) break;
      const right = left + 1;
      const child = right < this.entries.length && this.entries[right]!.distance < this.entries[left]!.distance
        ? right : left;
      if (this.entries[child]!.distance >= last.distance) break;
      this.entries[index] = this.entries[child]!;
      index = child;
    }
    this.entries[index] = last;
    return first;
  }
}

function makeQueryGraph(
  graph: WalkGraph,
  starts: Candidate[],
  finishes: Candidate[],
  blocked: ReadonlySet<number>,
): QueryGraph {
  const points = [...graph.nodes];
  const breakpoints = graph.edges.map(edge => new Map<number, number>([[0, edge.from], [1, edge.to]]));
  function at(edge: number, fraction: number): number {
    if (fraction <= 1e-10) return graph.edges[edge]!.from;
    if (fraction >= 1 - 1e-10) return graph.edges[edge]!.to;
    const existing = breakpoints[edge]!.get(fraction);
    if (existing !== undefined && existing !== 0) return existing;
    const id = points.length;
    points.push(interpolate(graph.nodes[graph.edges[edge]!.from]!, graph.nodes[graph.edges[edge]!.to]!, fraction));
    breakpoints[edge]!.set(fraction, id);
    return id;
  }
  const startNodes = starts.map(candidate => at(candidate.edge, candidate.fraction));
  const finishNodes = finishes.map(candidate => at(candidate.edge, candidate.fraction));
  const start = points.length;
  const finish = start + 1;
  const adjacency = Array.from({ length: finish + 1 }, () => [] as Arc[]);
  const add = (from: number, to: number, metres: number) => adjacency[from]!.push({ to, metres });

  for (const edge of graph.edges) {
    if (blocked.has(edge.id)) continue;
    const segments = [...breakpoints[edge.id]!.entries()].sort(([a], [b]) => a - b);
    for (let i = 1; i < segments.length; i++) {
      const [, from] = segments[i - 1]!;
      const [, to] = segments[i]!;
      const metres = distanceMeters(points[from]!, points[to]!);
      if (edge.direction !== -1) add(from, to, metres);
      if (edge.direction !== 1) add(to, from, metres);
    }
  }
  starts.forEach((candidate, index) => {
    adjacency[start]!.push({ to: startNodes[index]!, metres: candidate.metres, connector: { end: 'start', index } });
  });
  finishes.forEach((candidate, index) => {
    adjacency[finishNodes[index]!]!.push({ to: finish, metres: candidate.metres, connector: { end: 'finish', index } });
  });
  return { points, adjacency, start, finish, startCandidates: starts, finishCandidates: finishes };
}

function shortestPath(query: QueryGraph): { metres: number; nodes: number[]; start: Candidate; finish: Candidate } | undefined {
  const distances = Array<number>(query.adjacency.length).fill(Infinity);
  const parents: (Parent | undefined)[] = Array(query.adjacency.length);
  const heap = new MinHeap();
  distances[query.start] = 0;
  heap.push(query.start, 0);
  while (true) {
    const current = heap.pop();
    if (!current) break;
    if (current.distance !== distances[current.node]) continue;
    if (current.node === query.finish) break;
    for (const arc of query.adjacency[current.node]!) {
      const nextDistance = current.distance + arc.metres;
      if (nextDistance >= distances[arc.to]!) continue;
      distances[arc.to] = nextDistance;
      parents[arc.to] = { node: current.node, arc };
      heap.push(arc.to, nextDistance);
    }
  }
  if (!Number.isFinite(distances[query.finish])) return undefined;
  const path: number[] = [];
  let cursor = query.finish;
  while (cursor !== query.start) {
    const parent = parents[cursor];
    if (!parent) return undefined;
    path.push(parent.node);
    cursor = parent.node;
  }
  path.reverse();
  const finishParent = parents[query.finish]!;
  const startArc = parents[path[1]!]!.arc;
  if (!startArc.connector || !finishParent.arc.connector) throw new Error('Route overlay lost a place connector');
  return {
    metres: distances[query.finish]!,
    nodes: path.slice(1),
    start: query.startCandidates[startArc.connector.index]!,
    finish: query.finishCandidates[finishParent.arc.connector.index]!,
  };
}

function routeWithBlockedEdges(
  graph: WalkGraph,
  starts: Candidate[],
  finishes: Candidate[],
  blocked: ReadonlySet<number>,
): WalkRouteResult | undefined {
  const query = makeQueryGraph(graph, starts, finishes, blocked);
  const route = shortestPath(query);
  if (!route) return undefined;
  const coordinates = route.nodes.map(node => query.points[node]!);
  return {
    ok: true,
    coordinates,
    connectors: {
      start: route.start.metres > 0 ? [route.start.origin, route.start.point] : [],
      finish: route.finish.metres > 0 ? [route.finish.point, route.finish.origin] : [],
    },
    metres: route.metres,
    walkingMinutes: Math.ceil(route.metres / (WALKING_SPEED_KM_PER_HOUR * 1000 / 60)),
  };
}

/** Returns a router over immutable graph data. Connector candidates are cached per place. */
export function createWalkRouter(
  graph: WalkGraph,
  data: WalkwaysData,
  places: readonly Place[],
  closures: readonly RoadClosure[] = [],
): (start: Place, finish: Place, now: number) => WalkRouteResult {
  const candidates = new Map<string, Candidate[]>();
  const find = (place: Place): Candidate[] => {
    const id = place.properties.id;
    const cached = candidates.get(id);
    if (cached) return cached;
    const found = placeCandidates(place, graph, data);
    candidates.set(id, found);
    return found;
  };
  const knownPlaces = new Set(places.map(place => place.properties.id));
  return (start, finish, now) => {
    if (start.properties.id === finish.properties.id) return { ok: false, reason: 'same-place' };
    if (!knownPlaces.has(start.properties.id) || !knownPlaces.has(finish.properties.id)) {
      return { ok: false, reason: 'place-not-connected' };
    }
    const starts = find(start);
    const finishes = find(finish);
    if (!starts.length || !finishes.length) return { ok: false, reason: 'place-not-connected' };
    const blocked = closedEdges(graph, closures, now);
    const route = routeWithBlockedEdges(graph, starts, finishes, blocked);
    if (route) return route;
    if (blocked.size && routeWithBlockedEdges(graph, starts, finishes, new Set())) {
      return { ok: false, reason: 'blocked-by-closure' };
    }
    return { ok: false, reason: 'disconnected' };
  };
}
