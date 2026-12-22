import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const saved = readFileSync(new URL('../src/saved-places.ts', import.meta.url), 'utf8');

test('tour stop path covers place selection, wheel, Escape, drag, saved chips and stars', () => {
  assert.match(main, /function stopTour\(\): void/);
  assert.match(main, /map\.on\('dragstart', cancelTourOnMap\)/);
  assert.match(main, /addEventListener\('wheel', cancelTourOnMap/);
  assert.match(main, /event\.key === 'Escape'.*cancelTourOnMap/s);
  assert.match(main, /function selectPlace\([\s\S]*?cancelTourOnMap\(\)/);
  assert.match(main, /setUpSavedPlaces\([\s\S]*?cancelTourOnMap\)/);
  assert.match(saved, /open\.addEventListener\('click', \(\) => \{ onInteract\(\); onChoose/);
  assert.match(saved, /unstar\.addEventListener\('click', \(\) => \{\s*onInteract\(\)/);
  assert.match(saved, /button\.addEventListener\('click', \(\) => \{\s*onInteract\(\)/);
});
