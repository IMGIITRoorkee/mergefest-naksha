import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATEGORIES } from '../src/categories.ts';
import { categoriesJson, checkedPlaces } from '../src/public-data.ts';

test('categories.json has every category, with its label and colour', () => {
  const list = categoriesJson();
  assert.deepEqual(
    list.map((c) => c.key),
    Object.keys(CATEGORIES),
  );
  for (const c of list) {
    const info = CATEGORIES[c.key as keyof typeof CATEGORIES];
    assert.equal(c.label, info.label);
    assert.equal(c.color, info.color);
  }
});

test('publishes the real places file unchanged', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  assert.equal(checkedPlaces(text), text);
});

test('refuses to publish broken place data', () => {
  assert.throws(() => checkedPlaces('{"type":"Feature"}'));
  assert.throws(() => checkedPlaces('not json'));
});