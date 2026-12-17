import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stalePreviewNumbers } from '../scripts/stale-previews.ts';

test('preserves open PR previews and selects closed and merged PRs only', () => {
  assert.deepEqual(stalePreviewNumbers(
    [3, 4, 30].map(number => ({ number, path: `pr-${number}` })),
    [
      { number: 3, state: 'open', merged_at: null },
      { number: 4, state: 'closed', merged_at: null },
      { number: 30, state: 'closed', merged_at: '2026-01-01T00:00:00Z' },
    ],
  ), [4, 30]);
});

test('handles missing preview directories and PR records without selecting them', () => {
  assert.deepEqual(stalePreviewNumbers(
    [{ number: 9, path: 'pr-9' }, { number: 10, path: 'pr-10-extra' }],
    [{ number: 9, state: 'closed', merged_at: null }],
  ), [9]);
  assert.deepEqual(stalePreviewNumbers([], [{ number: 9, state: 'closed', merged_at: null }]), []);
});

test('rejects nested or mismatched directory names', () => {
  assert.deepEqual(stalePreviewNumbers(
    [{ number: 3, path: 'assets/pr-3' }, { number: 30, path: 'pr-3' }],
    [{ number: 3, state: 'closed', merged_at: null }, { number: 30, state: 'closed', merged_at: null }],
  ), []);
});
