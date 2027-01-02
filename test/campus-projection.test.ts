import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMPUS_BOUNDARY, CAMPUS_CENTER, distanceMeters, MAP_BOUNDS } from '../src/campus.ts';
import {
  campusHeight,
  syncOverviewMarkers,
  campusWidth,
  isInOverview,
  nearestDot,
  nearestRoads,
  overviewView,
  projectCampusPoint,
  resolveOverviewTap,
  unprojectCampusPoint,
  type OverviewRoad,
} from '../src/campus-projection.ts';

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

test('unprojectCampusPoint round-trips with projectCampusPoint and isInOverview matches SVG bounds', () => {
  for (const point of [CAMPUS_CENTER, ...CAMPUS_BOUNDARY.slice(0, 5)]) {
    const [x, y] = projectCampusPoint(...point);
    assert.ok(isInOverview(x, y));
    const back = unprojectCampusPoint(x, y);
    assert.ok(distanceMeters(point, back) <= 1, `expected round-trip within 1 m for ${point}`);
  }
  assert.equal(isInOverview(0, 0), true);
  assert.equal(isInOverview(campusWidth, campusHeight), true);
  assert.equal(isInOverview(-1, 0), false);
  assert.equal(isInOverview(0, -1), false);
  assert.equal(isInOverview(campusWidth + 1, 0), false);
  assert.equal(isInOverview(0, campusHeight + 1), false);
  // A point inside MAP_BOUNDS but outside CAMPUS_BOUNDS lies outside campus.svg.
  const [outsideLng, outsideLat] = [MAP_BOUNDS[0][0] + 0.001, CAMPUS_CENTER[1]];
  const [ox, oy] = projectCampusPoint(outsideLng, outsideLat);
  assert.equal(isInOverview(ox, oy), false);
});

test('nearestRoads hits stretches and endpoints with touch radius, scale invariance, and overlap ordering', () => {
  const stretchA: OverviewRoad<string> = { road: 'A', points: [[10, 100], [110, 100]] };
  const stretchB: OverviewRoad<string> = { road: 'B', points: [[10, 102], [110, 102]] };
  const parallel: OverviewRoad<string> = { road: 'P', points: [[10, 111], [110, 111]] };

  // Direct hit on a single road and endpoint hit.
  assert.deepEqual(nearestRoads([stretchA], { x: 50, y: 100 }, 1, 12), ['A']);
  assert.deepEqual(nearestRoads([stretchA], { x: 0, y: 100 }, 1, 12), ['A']);
  assert.deepEqual(nearestRoads([stretchA], { x: -3, y: 100 }, 1, 12), []);

  // Phone touch radius (22 px) catches taps that mouse radius (12 px) misses.
  assert.deepEqual(nearestRoads([stretchA], { x: 50, y: 118 }, 1, 12), []);
  assert.deepEqual(nearestRoads([stretchA], { x: 50, y: 118 }, 1, 22), ['A']);

  // Scale invariance: at scale 2, 18 SVG units is 36 screen px (outside 22 px radius).
  assert.deepEqual(nearestRoads([stretchA], { x: 50, y: 118 }, 2, 22), []);
  assert.deepEqual(nearestRoads([stretchA], { x: 50, y: 109 }, 2, 22), ['A']);

  // Overlapping stretches within margin return in distance then input order; distant parallel stretch does not.
  assert.deepEqual(nearestRoads([stretchA, stretchB, parallel], { x: 50, y: 101 }, 1, 12), ['A', 'B']);
  assert.deepEqual(nearestRoads([stretchB, stretchA], { x: 50, y: 101 }, 1, 12), ['B', 'A']);
  assert.deepEqual(nearestRoads([stretchA, stretchB], { x: 50, y: 102 }, 1, 12), ['B', 'A']);
  assert.deepEqual(nearestRoads([stretchA, parallel], { x: 50, y: 100 }, 1, 12), ['A']);
});

test('resolveOverviewTap prioritises drop mode, then place dots, then closed roads', () => {
  const dot = { x: 50, y: 100 };
  const road: OverviewRoad<string> = { road: 'R', points: [[10, 100], [110, 100]] };
  const other: OverviewRoad<string> = { road: 'R2', points: [[10, 100], [110, 100]] };

  // Drop mode always wins over both dots and closed roads.
  assert.equal(resolveOverviewTap([dot], { x: 50, y: 100 }, 1, true, [road], 22)?.type, 'drop');

  // Place dot wins when tapping on/near a dot sitting on a closed road.
  assert.deepEqual(resolveOverviewTap([dot], { x: 55, y: 100 }, 1, false, [road], 22), { type: 'place', dot });

  // Away from the dot, tapping the road returns all overlapping closures deterministically.
  assert.deepEqual(resolveOverviewTap([dot], { x: 90, y: 100 }, 1, false, [road, other], 12), { type: 'road', roads: ['R', 'R2'] });

  // Touch radius hits slightly off the stretch while mouse radius misses.
  assert.equal(resolveOverviewTap([dot], { x: 90, y: 118 }, 1, false, [road], 12), undefined);
  assert.deepEqual(resolveOverviewTap([dot], { x: 90, y: 118 }, 1, false, [road], 22), { type: 'road', roads: ['R'] });
});

test('syncOverviewMarkers hides places closed under openIds while preserving category filter', () => {
  const markers = [
    { place: { properties: { id: 'sbi', category: 'services', name: 'SBI' } }, dot: { hidden: false, style: { display: '' } }, x: 10, y: 10, visible: true },
    { place: { properties: { id: 'central-library', category: 'academic', name: 'Library' } }, dot: { hidden: false, style: { display: '' } }, x: 20, y: 20, visible: true },
  ];
  const allEnabled = { isEnabled: () => true };
  const openIds = new Set(['central-library']);

  const visible = syncOverviewMarkers(markers, allEnabled, openIds);
  assert.deepEqual(visible.map((m) => m.place.properties.id), ['central-library']);
  assert.equal(markers[0]!.visible, false);
  assert.equal(markers[0]!.dot.hidden, true);
  assert.equal(markers[0]!.dot.style.display, 'none');
  assert.equal(markers[1]!.visible, true);
  assert.equal(markers[1]!.dot.hidden, false);
});
