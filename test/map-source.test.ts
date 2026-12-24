import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { TILE_BOUNDS } from '../src/campus.ts';
import { canUseExtract, verifyExtract } from '../scripts/map-source.ts';

test('only connection failures on ordinary builds can use the saved extract', () => {
  for (const event of ['push', 'pull_request']) {
    for (const status of [5, 6, 7, 28]) assert.ok(canUseExtract(status, event));
    for (const status of [null, 0, 18, 22, 23, 60]) assert.ok(!canUseExtract(status, event));
  }
  for (const event of ['schedule', 'workflow_dispatch']) assert.ok(!canUseExtract(7, event));
});

test('a fallback keeps the original data date and cannot seed another release', t => {
  const dir = mkdtempSync(join(tmpdir(), 'naksha-source-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const campus = join(dir, 'campus.osm.pbf');
  const manifest = {
    source: 'geofabrik', timestamp: '2026-12-01T00:00:00Z', strategy: 'smart', bounds: TILE_BOUNDS,
    sha256: createHash('sha256').update('campus').digest('hex'),
  };
  const now = Date.parse('2026-12-15T00:00:00Z');
  const verify = (changes = {}) => verifyExtract(JSON.stringify({ ...manifest, ...changes }), campus, now);
  assert.throws(() => verify(), /ENOENT/);
  writeFileSync(campus, 'corrupt');
  assert.throws(() => verify(), /checksum/);
  writeFileSync(campus, 'campus');
  assert.deepEqual(verify(), { ...manifest, source: 'fallback' });
  assert.throws(() => verify(verify()), /source/);
  assert.throws(() => verify({ sha256: undefined }), /checksum/);
  assert.throws(() => verify({ strategy: 'simple' }), /strategy/);
  for (const timestamp of [undefined, 'bad date', '2026-11-30T23:59:59Z', '2026-12-15T00:00:01Z']) {
    assert.throws(() => verify({ timestamp }), /source date/);
  }
  const [w, s, e, n] = TILE_BOUNDS;
  verify({ bounds: [w - 1, s - 1, e + 1, n + 1] });
  for (const bounds of [undefined, [w, s, e], [String(w), s, e, n],
    [w + 0.001, s, e, n], [w, s + 0.001, e, n], [w, s, e - 0.001, n], [w, s, e, n - 0.001]]) {
    assert.throws(() => verify({ bounds }), /TILE_BOUNDS/);
  }
});
