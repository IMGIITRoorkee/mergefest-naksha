import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const saved = readFileSync(new URL('../src/saved-places.ts', import.meta.url), 'utf8');
const tourModule = readFileSync(new URL('../src/tour.ts', import.meta.url), 'utf8');

/** The source of a function, from its name to the closing brace at its own indent. */
function body(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n( *)function ${name}\\(`));
  assert.notEqual(start, -1, `function ${name} not found`);
  const indent = /\n( *)/.exec(source.slice(start))![1]!;
  const end = source.indexOf(`\n${indent}}\n`, start + 1);
  return source.slice(start, end);
}

test('tour stop path covers place selection, wheel, touch, Escape, drag, saved chips and stars', () => {
  assert.match(tourModule, /function stopTour\(\): void/);
  // Until the tour has loaded nothing plays; once it has, the map's stop path reaches it.
  assert.match(main, /const cancelTourOnMap = \(\) => campusTour\?\.cancel\(\);/);
  assert.match(tourModule, /cancel\(\) \{\s*if \(!tour\.hidden\) stopTour\(\);/);
  assert.match(main, /map\.on\('dragstart', cancelTourOnMap\)/);
  assert.match(main, /addEventListener\('wheel', cancelTourOnMap/);
  assert.match(main, /getCanvas\(\)\.addEventListener\('touchstart', cancelTourOnMap/);
  assert.match(main, /event\.key === 'Escape'.*cancelTourOnMap/s);
  assert.match(body(main, 'selectPlace'), /cancelTourOnMap\(\)/);
  // The map's chips and stars; the text view's call has no tour.
  assert.match(main, /setUpSavedPlaces\(\s*savedPlaces, savedContainer, places\.features, selectPlace,[^;]*openSavedPinOrBuilding, cancelTourOnMap,\s*\)/);
  assert.match(saved, /open\.addEventListener\('click', \(\) => \{\s*onInteract\(\);/);
  assert.match(saved, /unstar\.addEventListener\('click', \(\) => \{\s*onInteract\(\)/);
  assert.match(saved, /button\.addEventListener\('click', \(\) => \{\s*onInteract\(\)/);
});

test('newer ways to open a place stop the tour: rooms, mapped and starred buildings, events in search', () => {
  assert.match(main, /stopCampusTour = cancelTourOnMap;/);
  assert.match(body(main, 'openRoom'), /^\s*function openRoom\([^)]*\): void \{\s*stopCampusTour\(\);/);
  assert.match(body(main, 'openBuildingRooms'), /\): void \{\s*stopCampusTour\(\);/);
  assert.match(body(main, 'selectMapped'), /\): void \{\s*cancelTourOnMap\(\);/);
  assert.match(main, /\{ all: events, choose\(event\) \{\s*cancelTourOnMap\(\);/);
});

test('room links (#378), My rooms (#379) and search results or lists shown on the map stop the tour', () => {
  assert.match(body(main, 'openLinkedRoom'), /if \(!place\) return false;\s*stopCampusTour\(\);\s*openRoomPanel\(/);
  const myRooms = main.slice(main.indexOf('const myRooms'), main.indexOf('const createAddToListButton'));
  assert.match(myRooms, /open\(room, returnFocusTo, options\) \{\s*stopCampusTour\(\);\s*openRoomPanel\(room, returnFocusTo, options\);/);
  assert.match(body(main, 'showHighlight'), /\): void \{\s*(\/\/[^\n]*\n\s*)*cancelTourOnMap\(\);/);
});

test('the tour camera uses an offset, which the map doesn\'t keep, and never padding', () => {
  const tour = tourModule.slice(tourModule.indexOf('function tourOffset'), tourModule.indexOf('function stopTour'));
  assert.match(tour, /offset: tourOffset\(\)/);
  assert.doesNotMatch(tour, /padding/);
});

test('the tour and its stops load only when wanted, not with the map', () => {
  assert.doesNotMatch(main, /from '\.\.\/data\/tour\.json'/);
  assert.doesNotMatch(main, /from '\.\/tour-camera\.ts'/);
  assert.doesNotMatch(main, /^import \{[^}]*\} from '\.\/tour\.ts'/m);
  assert.match(main, /import type \{ CampusTour \} from '\.\/tour\.ts';/);
  assert.match(main, /import\('\.\/tour\.ts'\)/);
  assert.match(tourModule, /import tourData from '\.\.\/data\/tour\.json';/);
});
