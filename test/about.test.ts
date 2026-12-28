import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aboutStats } from '../src/about.ts';

describe('aboutStats', () => {
  it('shows the place count and the date in India time', () => {
    // 20:00 UTC on 25 December is already 26 December in Roorkee.
    assert.equal(
      aboutStats(42, '2026-12-25T20:00:00Z'),
      '42 places on the map · Last updated 26 December 2026',
    );
  });
});
