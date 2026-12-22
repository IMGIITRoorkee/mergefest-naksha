import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAMPUS_CENTER, isOnCampus, MAP_BOUNDS } from '../src/campus.ts';
import {
  linksToSomething,
  readSavedView,
  SAVED_VIEW_MAX_AGE_MS,
  saveView,
  type MapView,
} from '../src/saved-view.ts';

const NOW = Date.parse('2026-12-19T09:00:00Z');
const VIEW: MapView = { center: CAMPUS_CENTER, zoom: 17, bearing: 30, pitch: 20 };

function memoryStorage(saved?: unknown) {
  let text = saved === undefined ? null : typeof saved === 'string' ? saved : JSON.stringify(saved);
  return {
    getItem: () => text,
    setItem: (_key: string, value: string) => {
      text = value;
    },
  };
}

function read(saved: unknown, now = NOW) {
  const storage = memoryStorage(saved);
  return readSavedView(now, () => storage);
}

test('reads back the view it saved', () => {
  const storage = memoryStorage();
  saveView(VIEW, NOW, () => storage);
  assert.deepEqual(readSavedView(NOW, () => storage), VIEW);
});

test('gives nothing when no view has been saved', () => {
  assert.equal(read(undefined), undefined);
});

test('ignores values that are not a saved view', () => {
  for (const saved of ['{not json', 'null', '42', '"hello"', '[]', {}]) {
    assert.equal(read(saved), undefined, `should ignore ${JSON.stringify(saved)}`);
  }
});

test('ignores a view with a missing or broken field', () => {
  const good = { ...VIEW, savedAt: NOW };
  const broken = [
    { ...good, center: undefined },
    { ...good, center: [77.89] },
    { ...good, center: ['77.89', 29.86] },
    { ...good, center: [77.89, 29.86, 0] },
    { ...good, center: [Number.NaN, 29.86] },
    { ...good, center: [77.89, Number.POSITIVE_INFINITY] },
    { ...good, center: [181, 29.86] },
    { ...good, center: [77.89, -91] },
    { ...good, zoom: '17' },
    { ...good, zoom: null },
    { ...good, zoom: 99 },
    { ...good, bearing: 400 },
    { ...good, pitch: -5 },
    { ...good, savedAt: 'yesterday' },
    { ...good, savedAt: undefined },
  ];
  for (const saved of broken) {
    assert.equal(read(saved), undefined, `should ignore ${JSON.stringify(saved)}`);
  }
});

test('keeps a view outside the campus outline when inside MAP_BOUNDS, and ignores views outside MAP_BOUNDS', () => {
  // Just south of the campus boundary (Roorkee railway station), outside isOnCampus but inside MAP_BOUNDS.
  const southOfCampus: [number, number] = [77.8889, 29.8547];
  assert.equal(isOnCampus(southOfCampus), false);
  assert.deepEqual(
    read({ ...VIEW, center: southOfCampus, savedAt: NOW }),
    { ...VIEW, center: southOfCampus },
  );

  // Exact MAP_BOUNDS corners are accepted.
  const [[west, south], [east, north]] = MAP_BOUNDS;
  for (const corner of [
    [west, south],
    [east, north],
    [west, north],
    [east, south],
  ] as [number, number][]) {
    assert.deepEqual(read({ ...VIEW, center: corner, savedAt: NOW }), { ...VIEW, center: corner });
  }

  // Just outside each edge of MAP_BOUNDS or far outside is rejected.
  const epsilon = 0.00001;
  for (const outside of [
    [west - epsilon, south],
    [west, south - epsilon],
    [east + epsilon, north],
    [east, north + epsilon],
,
  ] as [number, number][]) {
    assert.equal(read({ ...VIEW, center: outside, savedAt: NOW }), undefined);
  }
});

test('ignores a view older than a week, and keeps one just under', () => {
  assert.equal(read({ ...VIEW, savedAt: NOW - SAVED_VIEW_MAX_AGE_MS - 1 }), undefined);
  assert.deepEqual(read({ ...VIEW, savedAt: NOW - SAVED_VIEW_MAX_AGE_MS + 60_000 }), VIEW);
});

test('ignores a view saved in the future', () => {
  assert.equal(read({ ...VIEW, savedAt: NOW + 60_000 }), undefined);
});

test('gives nothing, without throwing, when storage is blocked', () => {
  const blocked = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  assert.equal(readSavedView(NOW, blocked), undefined);
  assert.doesNotThrow(() => saveView(VIEW, NOW, blocked));
});

test('does not throw when storage is full', () => {
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    },
  };
  assert.doesNotThrow(() => saveView(VIEW, NOW, () => full));
});

test('a link to a place, pin or day wins over the saved view', () => {
  assert.equal(linksToSomething({ hash: '', search: '' }), false);
  assert.equal(linksToSomething({ hash: '#', search: '' }), false);
  assert.equal(linksToSomething({ hash: '', search: '?stress' }), false);
  assert.equal(linksToSomething({ hash: '#central-library', search: '' }), true);
  assert.equal(linksToSomething({ hash: '#pin=39J49LL8T4', search: '' }), true);
  assert.equal(linksToSomething({ hash: '', search: '?date=2026-12-20' }), true);
});
