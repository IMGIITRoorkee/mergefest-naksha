import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPhotos, hasMetadata } from '../src/photos.ts';

const clean = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]);
const tagged = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 2, 0xff, 0xda, 0, 2]);
const photo = { place: 'a', by: 'Someone', taken: '2026-12-17', alt: 'Front door', width: 4, height: 3 };
const ids = new Set(['a']);
const errors = (list: unknown, files: [string, Uint8Array][]) => checkPhotos(list, ids, new Map(files)).join('\n');

test('accepts a clean, credited photo', () => {
  assert.equal(errors([photo], [['a.jpg', clean]]), '');
});

test('rejects a missing, big, tagged, uncredited or unused photo', () => {
  assert.match(errors([photo], []), /is missing/);
  const big = new Uint8Array(200 * 1024);
  big.set(clean);
  assert.match(errors([photo], [['a.jpg', big]]), /over 100 KB/);
  assert.equal(hasMetadata(tagged), true);
  assert.match(errors([photo], [['a.jpg', tagged]]), /hidden data/);
  assert.match(errors([{ ...photo, by: '' }], [['a.jpg', clean]]), /who took/);
  assert.match(errors([], [['a.jpg', clean]]), /no place uses/);
  assert.match(errors([{ ...photo, taken: '2026-02-31' }], [['a.jpg', clean]]), /date/);
  assert.equal(errors([{ ...photo, taken: '2028-02-29' }], [['a.jpg', clean]]), '');
});
