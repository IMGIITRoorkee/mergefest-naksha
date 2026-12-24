import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  describeDistance,
  describeNearestPlace,
  formatCoordinates,
  formatPinHash,
  lookUpPin,
  pinAt,
  pinHashCode,
  pinShareUrl,
} from '../src/dropped-pin.ts';
import { MAP_BOUNDS } from '../src/campus.ts';
import { displayPlaceName } from '../src/i18n.ts';
import { parsePlaceId } from '../src/place-link.ts';
import type { Place } from '../src/places.ts';

const place = (id: string, name: string, coordinates: [number, number], name_hi?: string): Place => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { id, name, ...(name_hi ? { name_hi } : {}), category: 'academic' },
});
const places = [
  place('main-building', 'Main Building', [77.8965, 29.8649]),
  place('lhc', 'Lecture Hall Complex', [77.8941, 29.8638], 'व्याख्यान कक्ष संकुल'),
];

test('a pin sits at the centre of its DIGIPIN cell', () => {
  const pin = pinAt([77.8965, 29.8649])!;
  assert.equal(pin.code, 'CPM235JLKL');
  const again = pinAt(pin.point)!;
  assert.deepEqual(again, pin);
});

test('no pin outside the area the map shows', () => {
  assert.equal(pinAt([77.213033, 28.622788]), undefined);
});

test('a link opens the same pin that was shared', () => {
  const pin = pinAt([77.8941, 29.8638])!;
  const url = pinShareUrl({ origin: 'https://x.github.io', pathname: '/naksha/pr-9/', search: '?date=2026-12-19' }, pin);
  assert.equal(url, 'https://x.github.io/naksha/pr-9/?date=2026-12-19#pin=CPM234575P');
  const code = pinHashCode(new URL(url).hash)!;
  assert.deepEqual(lookUpPin(code), { pin });
  assert.equal(formatPinHash(pin), '#pin=CPM234575P');
});

test('a pin link is not read as a place id', () => {
  assert.equal(parsePlaceId('#pin=CPM234575P'), undefined);
  assert.equal(pinHashCode('#main-building'), undefined);
  assert.equal(parsePlaceId('#main-building'), 'main-building');
});

test('a broken code gives a message, not a pin', () => {
  for (const code of ['CPM234575', 'CPM234575PX', 'CPM2345750', '', '%E0%A4']) {
    const found = lookUpPin(code);
    assert.ok('error' in found, code);
    assert.match(found.error, /broken/);
  }
  assert.equal(pinHashCode('#pin=%E0%A4'), '');
});

test('a spot far off campus gives a message saying how far', () => {
  const found = lookUpPin('39J49LL8T4');
  assert.ok('error' in found);
  assert.equal(found.error, 'DIGIPIN 39J 49LL 8T4 is 154 km from campus, outside this map.');
});

test('the card names the nearest place', () => {
  assert.equal(describeNearestPlace(places, [77.8965, 29.86492]), 'At Main Building');
  assert.equal(describeNearestPlace(places, [77.8941, 29.8642]), '45 m from Lecture Hall Complex');
  assert.equal(describeNearestPlace([], [77.8941, 29.8642]), undefined);
});

test('describeNearestPlace uses getPlaceName and falls back to English when name_hi is absent', () => {
  const hi = (p: Place) => displayPlaceName(p, 'hi');
  assert.equal(describeNearestPlace(places, [77.8965, 29.86492], hi), 'At Main Building');
  assert.equal(describeNearestPlace(places, [77.8941, 29.86382], hi), 'At व्याख्यान कक्ष संकुल');
  assert.equal(describeNearestPlace(places, [77.8941, 29.8642], hi), '45 m from व्याख्यान कक्ष संकुल');
});

test('distances round to what someone would say', () => {
  assert.equal(describeDistance(42), '40 m');
  assert.equal(describeDistance(347), '350 m');
  assert.equal(describeDistance(1234), '1.2 km');
  assert.equal(describeDistance(152_400), '152 km');
});

test('coordinates have five decimals, about a metre', () => {
  assert.equal(formatCoordinates([77.896512, 29.864923]), '29.86492° N, 77.89651° E');
});

test('every pin dropped near the edge of the map opens from its own link', () => {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  // Walk just inside all four edges, finer than a DIGIPIN cell (about 4 m).
  const step = 0.00002;
  const edges: [number, number][] = [];
  for (let lng = west; lng <= east; lng += step) edges.push([lng, south + step / 4], [lng, north - step / 4]);
  for (let lat = south; lat <= north; lat += step) edges.push([west + step / 4, lat], [east - step / 4, lat]);
  let pins = 0;
  for (const point of edges) {
    const pin = pinAt(point);
    if (!pin) continue;
    pins++;
    assert.deepEqual(lookUpPin(pin.code), { pin }, `pin ${pin.code} dropped at ${point}`);
  }
  assert.ok(pins > edges.length * 0.25, `${pins} of ${edges.length}`);
});

test('cells whose centre is off the map give no pin, from a tap or a link', () => {
  // Reported in review: these used to make links the app then refused.
  for (const code of ['CPM2K874JT', 'CPM22FFM6L']) {
    assert.ok('error' in lookUpPin(code), code);
  }
});
