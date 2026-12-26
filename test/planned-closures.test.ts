import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Closure } from '../src/closures.ts';
import type { Holiday } from '../src/holidays.ts';
import { placeStatus } from '../src/place-status.ts';

// Sunday 20 December 2026, 9 pm.
const SUNDAY_NIGHT = '2026-12-20T21:00';
const BANK = 'Mo-Sa 10:00-16:00';

function closed(start: string, end: string): Closure {
  return { title: 'Made-up closure', place: 'sbi', reason: 'Made-up reason', start: `${start}+05:30`, end: `${end}+05:30` };
}

function status(hours: string, closures: Closure[], now = SUNDAY_NIGHT, holidays: Holiday[] = []): string {
  return placeStatus(hours, closures, new Date(`${now}+05:30`), holidays)!.text;
}

test('the next opening time skips a day that is closed all day', () => {
  assert.equal(status(BANK, []), 'Closed · opens Monday at 10 am');
  assert.equal(status(BANK, [closed('2026-12-21T00:00', '2026-12-22T00:00')]), 'Closed · opens Tuesday at 10 am');
  // Only the opening hours matter, not the rest of the day.
  assert.equal(status(BANK, [closed('2026-12-21T10:00', '2026-12-21T16:00')]), 'Closed · opens Tuesday at 10 am');
});

test('a place opens late when a closure ends during its hours', () => {
  assert.equal(status(BANK, [closed('2026-12-21T06:00', '2026-12-21T13:30')]), 'Closed · opens Monday at 1:30 pm');
});

test('a closure that starts after opening, or ends before it, changes nothing', () => {
  assert.equal(status(BANK, [closed('2026-12-21T12:00', '2026-12-21T16:00')]), 'Closed · opens Monday at 10 am');
  assert.equal(status(BANK, [closed('2026-12-21T06:00', '2026-12-21T10:00')]), 'Closed · opens Monday at 10 am');
});

test('closures that follow on from each other or overlap are skipped together', () => {
  const morning = closed('2026-12-21T09:00', '2026-12-21T12:00');
  const afternoon = closed('2026-12-21T12:00', '2026-12-21T15:00');
  const overlapping = closed('2026-12-21T11:00', '2026-12-22T11:00');
  assert.equal(status(BANK, [afternoon, morning]), 'Closed · opens Monday at 3 pm');
  assert.equal(status(BANK, [overlapping, morning]), 'Closed · opens Tuesday at 11 am');
});

test('a place with a break opens after it when the morning is closed', () => {
  assert.equal(status('Mo-Fr 09:00-12:00,14:00-17:00', [closed('2026-12-21T08:00', '2026-12-21T13:00')]), 'Closed · opens Monday at 2 pm');
});

test('an overnight shift can open after midnight, on the next day', () => {
  const canteen = 'Mo-Su 22:00-04:00';
  assert.equal(status(canteen, [closed('2026-12-20T21:30', '2026-12-21T01:00')]), 'Closed · opens Monday at 1 am');
});

test('a closure of a week or more gives the date it opens', () => {
  assert.equal(status(BANK, [closed('2026-12-21T00:00', '2026-12-27T00:00')]), 'Closed · opens 28 Dec at 10 am');
  assert.equal(status(BANK, [closed('2026-12-21T00:00', '2026-12-30T00:00')]), 'Closed · opens 30 Dec at 10 am');
});

test('a holiday after the closure is still mentioned', () => {
  const holidays = [{ date: '2026-12-22', name: 'Made-up holiday' }];
  assert.equal(
    status(BANK, [closed('2026-12-21T00:00', '2026-12-22T00:00')], SUNDAY_NIGHT, holidays),
    'Closed · usually opens Tuesday at 10 am · hours may differ (Made-up holiday)',
  );
});

test('a place that is open now is not affected by a closure on a later day', () => {
  assert.equal(status(BANK, [closed('2026-12-22T00:00', '2026-12-23T00:00')], '2026-12-21T11:00'), 'Open · closes at 4 pm');
});
