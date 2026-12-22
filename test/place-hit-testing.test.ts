import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findNearestDot } from '../src/place-hit-testing.ts';

test('selects the nearest dot, not the first candidate', () => {
  const result = findNearestDot(
    { x: 10, y: 0 },
    [
      { value: 'farther', point: { x: 20, y: 0 } },
      { value: 'nearest', point: { x: 12, y: 0 } },
    ],
    22,
  );
  assert.equal(result?.nearest.value, 'nearest');
});

test('keeps the first candidate when distances tie', () => {
  const result = findNearestDot(
    { x: 10, y: 0 },
    [
      { value: 'first', point: { x: 8, y: 0 } },
      { value: 'second', point: { x: 12, y: 0 } },
    ],
    22,
  );
  assert.equal(result?.nearest.value, 'first');
});

test('returns null when no dot is within range', () => {
  assert.equal(
    findNearestDot(
      { x: 0, y: 0 },
      [{ value: 'far', point: { x: 23, y: 0 } }],
      22,
    ),
    null,
  );
});

test('groups only dots whose centres are practically overlapping', () => {
  const result = findNearestDot(
    { x: 10, y: 0 },
    [
      { value: 'one', point: { x: 9, y: 0 } },
      { value: 'two', point: { x: 15, y: 0 } },
      { value: 'separate', point: { x: 30, y: 0 } },
    ],
    22,
    12,
  );
  assert.deepEqual(result?.overlaps.map((dot) => dot.value), ['one', 'two']);
});
