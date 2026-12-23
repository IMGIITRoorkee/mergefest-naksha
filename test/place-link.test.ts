import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingHash, clearedPlaceUrl, formatPlaceHash, parsePlaceId, parsePlacePath, placeShareUrl, resolveBuildingLink, selectedPlaceId } from '../src/place-link.ts';
import type { Place } from '../src/places.ts';

test('building links take precedence on place pages and only accept way and relation IDs', () => {
  assert.equal(buildingHash('way/239708034'), '#building/way/239708034');
  assert.equal(selectedPlaceId('/place/sbi/', '#building/way/239708034'), undefined);
  assert.equal(parsePlaceId('#building/way/239708034'), undefined);
  assert.equal(resolveBuildingLink('#sbi', []), undefined);
  assert.equal(resolveBuildingLink('#building/relation/42', [])?.building, 'relation/42');
  for (const id of ['', 'node/42', 'way/0', 'way/-1', 'way/12/foo', 'relation/abc']) {
    assert.ok(resolveBuildingLink('#building/' + id, [])?.notice);
  }
});

test('a building link follows a directory entry by its OSM ID or one of its buildings', () => {
  const place: Place = {
    type: 'Feature',
    properties: { id: 'block', name: 'New name', category: 'academic', osm: 'way/12', buildings: ['relation/34'] },
    geometry: { type: 'Point', coordinates: [77.896, 29.866] },
  };
  for (const osm of ['way/12', 'relation/34']) {
    assert.equal(resolveBuildingLink(buildingHash(osm), [place])?.place, place);
  }
  assert.equal(resolveBuildingLink('#building/relation/12', [place])?.building, 'relation/12');
});

test('placeShareUrl keeps the path and query and replaces any hash', () => {
  assert.equal(
    placeShareUrl(
      { origin: 'https://imgiitroorkee.github.io', pathname: '/mergefest-naksha/pr-75/', search: '?date=2026-12-18' },
      'central-library',
    ),
    'https://imgiitroorkee.github.io/mergefest-naksha/pr-75/?date=2026-12-18#central-library',
  );
  assert.equal(
    placeShareUrl({ origin: 'http://localhost:5173', pathname: '/', search: '' }, 'main building'),
    'http://localhost:5173/#main%20building',
  );
});

test('parsePlaceId extracts a place id from a URL hash', () => {
  assert.equal(parsePlaceId('#central-library'), 'central-library');
  assert.equal(parsePlaceId('central-library'), 'central-library');
  assert.equal(parsePlaceId('#  main-building  '), 'main-building');
  assert.equal(parsePlaceId('#central%2Dlibrary'), 'central-library');
});

test('parsePlaceId returns undefined for empty or malformed hashes', () => {
  assert.equal(parsePlaceId(''), undefined);
  assert.equal(parsePlaceId('#'), undefined);
  assert.equal(parsePlaceId('#   '), undefined);
  assert.equal(parsePlaceId('#%E0%A4%A'), undefined);
});

test('formatPlaceHash builds a hash for a place id', () => {
  assert.equal(formatPlaceHash('central-library'), '#central-library');
});

test('parsePlacePath reads static routes under root and preview prefixes without affecting hashes', () => {
  assert.equal(parsePlacePath('/place/central-library/'), 'central-library');
  assert.equal(parsePlacePath('/mergefest-naksha/pr-12/place/central-library/'), 'central-library');
  assert.equal(parsePlacePath('/place/hindi-%E0%A4%95/'), 'hindi-क');
  assert.equal(parsePlacePath('/place/%E0%A4%A/'), undefined);
  assert.equal(parsePlacePath('/other/central-library/'), undefined);
  assert.equal(selectedPlaceId('/place/central-library/',''), 'central-library');
  assert.equal(selectedPlaceId('/place/central-library/','#other-place'), 'other-place');
  assert.equal(selectedPlaceId('/place/central-library/','#pin=39J-49L-L8T4'), undefined);
  assert.equal(selectedPlaceId('/place/central-library/','#list=Banks/sbi'), undefined);
});

test('clearedPlaceUrl preserves pathname and search on root and PR preview paths', () => {
  assert.equal(clearedPlaceUrl({ pathname: '/iitr-campus-map/', search: '' }), '/iitr-campus-map/');
  assert.equal(
    clearedPlaceUrl({ pathname: '/mergefest-naksha/pr-75/', search: '?dark=1' }),
    '/mergefest-naksha/pr-75/?dark=1',
  );
});
