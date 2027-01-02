import assert from 'node:assert/strict';
import test from 'node:test';
import { joinsHindi } from '../src/hindi-font.ts';

test('Hindi is drawn when the letters join, and not when each comes out as a box', () => {
  const widths = (joined: number) => (text: string) => (text === 'क्ष' ? joined : 50);
  assert.equal(joinsHindi(widths(62)), true);
  // Two or three boxes, or the two letters side by side.
  for (const width of [100, 150]) assert.equal(joinsHindi(widths(width)), false);
});
