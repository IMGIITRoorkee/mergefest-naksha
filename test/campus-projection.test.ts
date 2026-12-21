import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMPUS_BOUNDARY } from '../src/campus.ts';
import { campusHeight, campusWidth, nearestDot, overviewView, projectCampusPoint } from '../src/campus-projection.ts';

test('reset fits the campus after a pan in both phone orientations', () => {
  for (const [width, height] of [[360, 266], [439, 315]] as const) {
    const view = overviewView(width, height, 1, -100, 5000);
    assert.equal(view.x, campusWidth / 2);
    assert.equal(view.y, campusHeight / 2);
    for (const point of CAMPUS_BOUNDARY) {
      const [x, y] = projectCampusPoint(...point);
      assert.ok(Math.abs(x - view.x) < view.w / 2);
      assert.ok(Math.abs(y - view.y) < view.h / 2);
    }
  }
});

test('zoom keeps the selected location centred and clamps a drag at the map edges', () => {
  const view = overviewView(360, 266, 4, 800, 900);
  assert.equal(view.x, 800);
  assert.equal(view.y, 900);
  const edge = overviewView(360, 266, 4, -500, 3000);
  assert.equal(edge.x, view.w / 2);
  assert.equal(edge.y, campusHeight - view.h / 2);
  assert.equal(overviewView(900, 200, 2, 0, 0).x, campusWidth / 2);
});

test('a tap selects the nearer neighbour, and the hit radius stays fixed on screen', () => {
  const a = { x: 10, y: 20 };
  const b = { x: 20, y: 20 };
  assert.equal(nearestDot([a, b], { x: 17, y: 20 }, 1), b);
  assert.equal(nearestDot([b, a], { x: 11, y: 20 }, 1), a);
  assert.equal(nearestDot([a], { x: 10, y: 30 }, 1), a);
  assert.equal(nearestDot([a], { x: 10, y: 30 }, 2), undefined);
  assert.equal(nearestDot([], a, 1), undefined);
});
