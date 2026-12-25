import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceMeters, type LngLat } from '../src/campus.ts';
import { formatNearMeDistance, nearestPlaces } from '../src/near-me.ts';
import type { Place } from '../src/places.ts';

const CENTRE: LngLat = [77.8962, 29.8664];

function offset(east: number): LngLat {
  const longitude = CENTRE[0] + east / (111_320 * Math.cos(CENTRE[1] * Math.PI / 180));
  return [longitude, CENTRE[1]];
}

function place(id: string, east: number): Place {
  return {
    type: 'Feature',
    properties: { id, name: id, category: 'academic' },
    geometry: { type: 'Point', coordinates: offset(east) },
  };
}

test('sorts places by straight-line distance', () => {
  const result = nearestPlaces(CENTRE, [place('far', 300), place('near', 20), place('middle', 100)]);
  assert.deepEqual(result.map(({ place }) => place.properties.id), ['near', 'middle', 'far']);
  assert.ok(Math.abs(result[0]!.meters - distanceMeters(CENTRE, offset(20))) < 0.5);
});

test('limits results to five places', () => {
  const result = nearestPlaces(CENTRE, Array.from({ length: 8 }, (_, i) => place(`place-${i}`, (i + 1) * 10)));
  assert.equal(result.length, 5);
});

test('rounds labels to the nearest 10 metres', () => {
  assert.equal(formatNearMeDistance(114), 'about 110 m');
  assert.equal(formatNearMeDistance(116), 'about 120 m');
  assert.equal(formatNearMeDistance(9), 'nearby');
  assert.equal(formatNearMeDistance(0), 'nearby');
});
