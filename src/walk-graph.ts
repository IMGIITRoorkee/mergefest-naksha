import { distanceMeters, type LngLat } from './campus.ts';

export type WalkEdgeData = [from: number, to: number, steps: 0 | 1, direction: -1 | 0 | 1];

export interface WalkwaysData {
  nodes: LngLat[];
  edges: WalkEdgeData[];
  entrances: Record<string, number[]>;
  outlines: Record<string, number[][]>;
}

export interface WalkGraphEdge {
  id: number;
  from: number;
  to: number;
  steps: boolean;
  direction: -1 | 0 | 1;
  metres: number;
}

export interface WalkGraphArc {
  to: number;
  edge: number;
  metres: number;
  steps: boolean;
}

export interface WalkGraph {
  nodes: LngLat[];
  edges: WalkGraphEdge[];
  adjacency: WalkGraphArc[][];
}

/** Turns the saved OSM node-index edges into a weighted graph. */
export function buildWalkGraph(data: WalkwaysData): WalkGraph {
  const edges = data.edges.map(([from, to, steps, direction], id) => {
    const a = data.nodes[from];
    const b = data.nodes[to];
    if (!a || !b) throw new Error(`Walking edge ${id} references a missing node`);
    const metres = distanceMeters(a, b);
    if (!Number.isFinite(metres) || metres <= 0) throw new Error(`Walking edge ${id} has invalid length`);
    return { id, from, to, steps: steps === 1, direction, metres };
  });
  const adjacency = Array.from({ length: data.nodes.length }, () => [] as WalkGraphArc[]);
  for (const edge of edges) {
    if (edge.direction !== -1) adjacency[edge.from]!.push({
      to: edge.to, edge: edge.id, metres: edge.metres, steps: edge.steps,
    });
    if (edge.direction !== 1) adjacency[edge.to]!.push({
      to: edge.from, edge: edge.id, metres: edge.metres, steps: edge.steps,
    });
  }
  return { nodes: data.nodes, edges, adjacency };
}
