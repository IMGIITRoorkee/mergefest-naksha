import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOpenPlaceIds, openNowNoteText } from '../src/open-now.ts';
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

test('on a public holiday, keeps only places whose hours cover it', () => {
  const holidays: Holiday[] = [{ date: '2026-10-02', name: 'Gandhi Jayanti' }];
  const places = [
    makePlace('sbi', 'Mo-Sa 10:00-16:00; Sa[2,4] off; PH off'),
    makePlace('library', 'Mo-Su 08:30-24:00'),
    makePlace('hospital', '24/7'),
    makePlace('shop', 'Mo-Sa 10:00-20:00; PH 10:00-14:00'),
    makePlace('no-hours'),
  ];

  // Friday, 2026-10-02 11:00 IST (05:30 UTC)
  const holidayMorning = new Date('2026-10-02T05:30:00Z');
  assert.deepEqual(getOpenPlaceIds(places, holidayMorning, holidays), ['hospital', 'shop']);

  // The next morning everything usual is back.
  const nextMorning = new Date('2026-10-03T05:30:00Z');
  assert.deepEqual(getOpenPlaceIds(places, nextMorning, holidays), ['sbi', 'library', 'hospital', 'shop']);
});

test('the note says what is left out on a holiday in India', () => {
  const holidays: Holiday[] = [{ date: '2026-12-25', name: 'Christmas Day' }];
  const usual = 'Showing only places with known opening hours that are open right now.';
  assert.equal(openNowNoteText(new Date('2026-12-24T23:59+05:30'), holidays), usual);
  assert.equal(
    openNowNoteText(new Date('2026-12-25T00:00+05:30'), holidays),
    `${usual} Places whose hours may differ today (Christmas Day) are left out.`,
  );
});
