import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeArea, freeAreaOffset } from '../src/tour-camera.ts';

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

test('on a laptop the title card takes the top, and the tour card in the corner only its side', () => {
  const size = { width: 1280, height: 800 };
  const free = freeArea([rect(12, 12, 1106, 316), rect(1118, 12, 1268, 467), rect(12, 545, 354, 788)], size);
  // No room is kept at the bottom for the tour card.
  assert.deepEqual(free, rect(370, 332, 1102, 800));
  assert.deepEqual(freeAreaOffset(free, size), [96, 166]);
});

test('on a landscape phone the tall tour card takes the left side', () => {
  const size = { width: 740, height: 360 };
  const free = freeArea([rect(12, 12, 348, 138), rect(12, 146, 162, 182), rect(12, 105, 354, 348)], size);
  assert.deepEqual(free, rect(370, 0, 740, 360));
  assert.deepEqual(freeAreaOffset(free, size), [185, 0]);
});

test('on a portrait phone the stop goes between the title card and the tour card', () => {
  const size = { width: 360, height: 740 };
  const free = freeArea([rect(12, 12, 348, 138), rect(198, 146, 348, 178), rect(12, 455, 348, 698)], size);
  assert.deepEqual(free, rect(0, 194, 360, 439));
  assert.deepEqual(freeAreaOffset(free, size), [0, -53]);
});

test('ignores hidden, off-screen and all-covering cards', () => {
  const size = { width: 400, height: 300 };
  assert.deepEqual(freeArea([rect(0, 0, 0, 0), rect(500, 0, 600, 100)], size), rect(0, 0, 400, 300));
  assert.deepEqual(freeArea([rect(-10, -10, 410, 310)], size), rect(0, 0, 400, 300));
  assert.deepEqual(freeAreaOffset(rect(0, 0, 400, 300), size), [0, 0]);
});
