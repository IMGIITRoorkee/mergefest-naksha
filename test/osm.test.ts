import assert from 'node:assert/strict';
import { test } from 'node:test';
import { osmUrl } from '../src/osm.ts';

test('links a node, a way and a relation to OpenStreetMap', () => {
  assert.equal(osmUrl('node/123'), 'https://www.openstreetmap.org/node/123');
  assert.equal(osmUrl('way/289730185'), 'https://www.openstreetmap.org/way/289730185');
  assert.equal(osmUrl('relation/8255183'), 'https://www.openstreetmap.org/relation/8255183');
});

test('gives no link when there is no OSM reference', () => {
  assert.equal(osmUrl(undefined), undefined);
});

test('gives no link for a malformed OSM reference', () => {
  assert.equal(osmUrl(''), undefined);
  assert.equal(osmUrl('way/abc'), undefined);
  assert.equal(osmUrl('road/123'), undefined);
  assert.equal(osmUrl('way/123/extra'), undefined);
});