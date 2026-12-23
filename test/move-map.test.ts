import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LngLat } from '../src/campus.ts';
import { moveMap, type MovableMap } from '../src/move-map.ts';

const camera = { center: [77.8948, 29.8653] as LngLat, zoom: 17 };

/** Stands in for MapLibre. `onFly` says what flyTo does: animate, finish at once, or nothing. */
class FakeMap implements MovableMap {
  calls: string[] = [];
  moving = false;
  listeners = new Set<() => void>();
  onFly: 'animate' | 'finish' | 'nothing';

  constructor(onFly: 'animate' | 'finish' | 'nothing' = 'animate') {
    this.onFly = onFly;
  }
  flyTo() {
    this.calls.push('flyTo');
    this.stop();
    if (this.onFly === 'nothing') return;
    this.moving = true;
    if (this.onFly === 'finish') this.stop();
  }
  easeTo() {
    this.calls.push('easeTo');
    this.moving = true;
    this.stop();
  }
  jumpTo() {
    this.calls.push('jumpTo');
    this.moving = true;
    this.stop();
  }
  /** Ends the current movement, as arriving or being interrupted does. */
  stop() {
    if (!this.moving) return;
    this.moving = false;
    const listeners = [...this.listeners];
    this.listeners.clear();
    for (const listener of listeners) listener();
  }
  isMoving() {
    return this.moving;
  }
  once(_type: 'moveend', listener: () => void) {
    this.listeners.add(listener);
  }
  off(_type: 'moveend', listener: () => void) {
    this.listeners.delete(listener);
  }
}

test('waits until the map has stopped flying', () => {
  const map = new FakeMap();
  let stops = 0;
  moveMap(map, camera, false, () => stops++);
  assert.equal(stops, 0);
  map.stop();
  assert.equal(stops, 1);
  assert.deepEqual(map.calls, ['flyTo']);
});

for (const onFly of ['finish', 'nothing'] as const) {
  test(`calls back once when the map is already there (moveend: ${onFly === 'finish' ? 'at once' : 'never'})`, () => {
    const map = new FakeMap(onFly);
    let stops = 0;
    moveMap(map, camera, false, () => stops++);
    assert.equal(stops, 1);
    assert.equal(map.listeners.size, 0);
  });
}

test('jumps instead of flying with reduced motion', () => {
  const map = new FakeMap();
  let stops = 0;
  moveMap(map, camera, true, () => stops++);
  assert.deepEqual(map.calls, ['jumpTo']);
  assert.equal(stops, 1);
});

test('eases at once instead of jumping when there is an offset, since jumpTo drops it', () => {
  const map = new FakeMap();
  let stops = 0;
  moveMap(map, { ...camera, offset: [40, -20] }, true, () => stops++);
  assert.deepEqual(map.calls, ['easeTo']);
  assert.equal(stops, 1);
});

test('does not mistake the end of an earlier movement for its own', () => {
  const map = new FakeMap();
  map.moving = true;
  let stops = 0;
  moveMap(map, camera, false, () => stops++);
  assert.equal(stops, 0);
  map.stop();
  assert.equal(stops, 1);
});

test('a cancelled move never calls back', () => {
  const map = new FakeMap();
  const stopped: string[] = [];
  const cancel = moveMap(map, camera, false, () => stopped.push('first'));
  cancel();
  moveMap(map, camera, false, () => stopped.push('second'));
  map.stop();
  assert.deepEqual(stopped, ['second']);
});
