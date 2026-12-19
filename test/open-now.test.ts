import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOpenPlaceIds } from '../src/open-now.ts';
import type { Holiday } from '../src/holidays.ts';
import type { Place } from '../src/places.ts';

function makePlace(id: string, openingHours?: string): Place {
  return {
    type: 'Feature',
    properties: {
      id,
      name: id,
      category: 'services',
      ...(openingHours !== undefined ? { opening_hours: openingHours } : {}),
    },
    geometry: {
      type: 'Point',
      coordinates: [77.895, 29.865],
    },
  };
}

test('includes open places and excludes closed places and places without hours', () => {
  const places = [
    makePlace('open-24-7', '24/7'),
    makePlace('office-hours', 'Mo-Fr 09:00-17:00'),
    makePlace('no-hours'),
    makePlace('bad-hours', 'whenever'),
  ];

  // Wednesday, 2026-10-14 10:00 IST (04:30 UTC)
  const wedMorning = new Date('2026-10-14T04:30:00Z');
  assert.deepEqual(getOpenPlaceIds(places, wedMorning), ['open-24-7', 'office-hours']);

  // Wednesday, 2026-10-14 20:00 IST (14:30 UTC)
  const wedEvening = new Date('2026-10-14T14:30:00Z');
  assert.deepEqual(getOpenPlaceIds(places, wedEvening), ['open-24-7']);
});

test('excludes places marked PH off on a public holiday', () => {
  const holidays: Holiday[] = [{ date: '2026-10-02', name: 'Gandhi Jayanti' }];
  const places = [
    makePlace('sbi', 'Mo-Sa 10:00-16:00; Sa[2,4] off; PH off'),
    makePlace('library', 'Mo-Su 08:30-24:00'),
    makePlace('no-hours'),
  ];

  // Friday, 2026-10-02 11:00 IST (05:30 UTC)
  const holidayMorning = new Date('2026-10-02T05:30:00Z');
  assert.deepEqual(getOpenPlaceIds(places, holidayMorning, holidays), ['library']);
});
