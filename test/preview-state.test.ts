import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayDeployPreview } from '../scripts/preview-state.ts';

const sha = 'a'.repeat(40);
test('accepts an open PR when its head SHA matches the build', () => {
  assert.equal(mayDeployPreview({ state: 'open', merged: false, head: { sha } }, sha), true);
});
test('rejects a closed PR', () => {
  assert.equal(mayDeployPreview({ state: 'closed', merged: false, head: { sha } }, sha), false);
});
test('rejects a merged PR', () => {
  assert.equal(mayDeployPreview({ state: 'closed', merged: true, head: { sha } }, sha), false);
});
test('rejects a missing PR', () => { assert.equal(mayDeployPreview(null, sha), false); });
test('rejects an outdated build SHA', () => {
  assert.equal(mayDeployPreview({ state: 'open', merged: false, head: { sha: 'b'.repeat(40) } }, sha), false);
});
test('allows a fresh build after a PR is reopened', () => {
  assert.equal(mayDeployPreview({ state: 'open', merged: false, head: { sha } }, sha), true);
});
