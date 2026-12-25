import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWalkGraph, type WalkwaysData } from '../src/walk-graph.ts';

const data: WalkwaysData = {
  nodes: [[77.8962, 29.8664], [77.8963, 29.8664], [77.8964, 29.8664], [77.8965, 29.8664]],
  edges: [[0, 1, 0, 0], [1, 2, 1, 1], [3, 2, 0, -1]],
  entrances: {},
  outlines: {},
};

test('builds weighted adjacency edges with steps and pedestrian-only direction', () => {
  const graph = buildWalkGraph(data);
  assert.equal(graph.edges.length, 3);
  assert.equal(graph.edges[0]!.steps, false);
  assert.equal(graph.edges[1]!.steps, true);
  assert.equal(graph.edges[1]!.direction, 1);
  assert.equal(graph.edges[2]!.direction, -1);
  assert.ok(graph.edges.every(edge => edge.metres > 9 && edge.metres < 10));
  assert.deepEqual(graph.adjacency[1]!.map(arc => [arc.to, arc.steps]), [[0, false], [2, true]]);
  assert.deepEqual(graph.adjacency[2]!.map(arc => arc.to), [3]);
});

test('rejects an edge with a missing endpoint instead of silently dropping it', () => {
  assert.throws(() => buildWalkGraph({ ...data, edges: [[0, 9, 0, 0]] }), /references a missing node/);
});
