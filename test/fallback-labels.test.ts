import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeLabels } from '../src/fallback-labels.ts';

const viewport = { left: 0, top: 0, right: 360, bottom: 740 };
const hospital = { id: 'hospital', _sortKey: -2990, x: 180, y: 370, width: 96, height: 16 };
const canteen = { ...hospital, id: 'canteen', _sortKey: -980 };

test('nearby places use different sides of their dots in sort key order', () => {
  const result = placeLabels([{ ...canteen, x: 205 }, hospital], viewport, []);
  assert.deepEqual([...result.keys()], ['hospital', 'canteen']);
  assert.ok(result.get('hospital')!.top > hospital.y);
  assert.ok(result.get('canteen')!.bottom < canteen.y);
});

test('the selected place wins the only slot and both labels return when there is room', () => {
  const places = [canteen, hospital];
  const narrow = { left: 130, right: 230, top: 362, bottom: 400 };
  assert.deepEqual([...placeLabels(places, narrow, []).keys()], ['hospital']);
  assert.deepEqual([...placeLabels(places, narrow, [], 'canteen').keys()], ['canteen']);
  assert.equal(placeLabels(places, viewport, []).size, 2);
});

test('Show all puts matches ahead of faded names but keeps the selected name first', () => {
  const narrow = { left: 130, right: 230, top: 362, bottom: 400 };
  const places = [hospital, canteen];
  const matches = new Set(['canteen']);
  assert.deepEqual([...placeLabels(places, narrow, [], undefined, matches).keys()], ['canteen']);
  assert.deepEqual([...placeLabels(places, narrow, [], 'hospital', matches).keys()], ['hospital']);
  assert.deepEqual([...placeLabels(places, viewport, [], undefined, matches).keys()], ['canteen', 'hospital']);
});

test('alternate positions avoid controls and even dots whose names cannot fit', () => {
  const warning = { left: 0, top: 0, right: 360, bottom: 355 };
  const other = { ...canteen, width: 500, y: 390 };
  const result = placeLabels([hospital, other], viewport, [warning]);
  assert.equal(result.size, 1);
  const box = result.get('hospital')!;
  assert.ok(box.top >= warning.bottom);
  assert.ok(box.left > hospital.x || box.right < hospital.x);
});

test('offscreen dots and clipped names are skipped until the view changes', () => {
  const places = [{ ...hospital, x: -1 }, { ...canteen, x: 355, y: 736 }];
  const result = placeLabels(places, viewport, []);
  assert.deepEqual([...result.keys()], ['canteen']);
  const box = result.get('canteen')!;
  assert.ok(box.right <= viewport.right && box.bottom <= viewport.bottom);
  assert.equal(placeLabels(places, viewport, [viewport]).size, 0);
});
