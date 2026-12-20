import assert from 'node:assert/strict';
import test from 'node:test';
import type { Holiday } from '../src/holidays.ts';
import { formatWeeklyHours, getOpeningStatus, parseOpeningHours } from '../src/opening-hours.ts';

const BANK = 'Mo-Sa 10:00-16:00; Sa[2,4] off';
const BANK_WITH_HOLIDAYS = `${BANK}; PH off`;
const HOLIDAYS: Holiday[] = [
  { date: '2027-01-26', name: 'Republic Day' },
  { date: '2027-03-26', name: 'Good Friday' },
];

/** The status at a time in India, such as '2027-01-09T11:00'. */
function statusAt(hours: string, time: string): string {
  return getOpeningStatus(parseOpeningHours(hours)!, new Date(`${time}+05:30`), HOLIDAYS).text;
}

// January 2027 has five Saturdays.
test('is closed on the second and fourth Saturdays only', () => {
  for (const day of ['02', '16', '30']) assert.equal(statusAt(BANK, `2027-01-${day}T11:00`), 'Open · closes at 4 pm');
  for (const day of ['09', '23']) assert.match(statusAt(BANK, `2027-01-${day}T11:00`), /^Closed/);
});

test('skips days that are off when saying when it opens', () => {
  assert.equal(statusAt(BANK, '2027-01-08T17:00'), 'Closed · opens Monday at 10 am');
  assert.equal(statusAt('Mo-Sa 10:00-16:00; Su off', '2027-01-02T17:00'), 'Closed · opens Monday at 10 am');
});

test('counts weeks from the end of the month', () => {
  const hours = 'Mo-Sa 10:00-16:00; Sa[-1] off';
  assert.match(statusAt(hours, '2027-01-30T11:00'), /^Closed/);
  assert.equal(statusAt(hours, '2027-01-23T11:00'), 'Open · closes at 4 pm');
});

test('gives the date when it next opens more than a week away', () => {
  assert.equal(statusAt('Sa[1] 10:00-12:00', '2027-01-02T13:00'), 'Closed · opens 6 Feb at 10 am');
});

test('finishes an overnight shift on a day that is off', () => {
  // 15 December 2026 is a Tuesday.
  assert.equal(statusAt('Mo-Su 14:00-02:00; Tu off', '2026-12-15T01:00'), 'Open · closes at 2 am');
});

test('rejects what it cannot read', () => {
  for (const hours of ['Sa[0] off', 'Sa[6] off', 'Sa[] off', 'Mo-Sa[2] off', 'Su closed']) {
    assert.equal(parseOpeningHours(hours), null, hours);
  }
});

test('gives the holiday as the reason', () => {
  assert.equal(statusAt(BANK_WITH_HOLIDAYS, '2027-01-26T11:00'), 'Closed today · Republic Day');
});

test('says hours may differ on a holiday when they have no PH rule', () => {
  const status = getOpeningStatus(parseOpeningHours(BANK)!, new Date('2027-01-26T11:00+05:30'), HOLIDAYS);
  assert.deepEqual(status, {
    isOpen: false,
    isUnsure: true,
    text: 'Usually open until 4 pm · hours may differ today (Republic Day)',
  });
  assert.equal(
    statusAt(BANK, '2027-01-26T08:00'),
    'Closed · usually opens at 10 am · hours may differ today (Republic Day)',
  );
  assert.equal(statusAt(BANK, '2027-01-26T17:00'), 'Closed · opens Wednesday at 10 am');
});

test('is sure again the day before and the day after a holiday', () => {
  for (const day of ['25', '27']) assert.equal(statusAt(BANK, `2027-01-${day}T11:00`), 'Open · closes at 4 pm');
  assert.equal(
    statusAt(BANK, '2027-01-25T17:00'),
    'Closed · usually opens Tuesday at 10 am · hours may differ (Republic Day)',
  );
});

test('only the shift that starts on the holiday may differ', () => {
  const night = 'Mo-Su 14:00-02:00';
  assert.equal(statusAt(night, '2027-01-26T01:00'), 'Open · closes at 2 am');
  assert.equal(
    statusAt(night, '2027-01-26T15:00'),
    'Usually open until 2 am · hours may differ today (Republic Day)',
  );
  assert.equal(statusAt(night, '2027-01-27T01:00'), 'Usually open until 2 am · hours may differ (Republic Day)');
  assert.equal(statusAt(night, '2027-01-27T15:00'), 'Open · closes at 2 am');
});

test('keeps 24/7 places, PH hours and usual days off as they are on holidays', () => {
  assert.equal(statusAt('24/7', '2027-01-26T11:00'), 'Open 24 hours');
  assert.equal(statusAt('Mo-Su 10:00-16:00; PH 10:00-12:00', '2027-01-26T11:00'), 'Open · closes at 12 pm');
  assert.equal(statusAt('Mo-Su 10:00-16:00; Tu off', '2027-01-26T11:00'), 'Closed · opens Wednesday at 10 am');
});

test('marks the holiday in the weekly hours', () => {
  const week = (hours: string) =>
    formatWeeklyHours(parseOpeningHours(hours)!, new Date('2027-01-25T11:00+05:30'), HOLIDAYS);
  assert.deepEqual(week(BANK).slice(0, 3), [
    { day: 'Monday', hours: '10 am–4 pm' },
    { day: 'Tuesday', hours: '10 am–4 pm', note: 'May differ · Republic Day' },
    { day: 'Wednesday', hours: '10 am–4 pm' },
  ]);
  for (const hours of [BANK_WITH_HOLIDAYS, 'Mo-Su 10:00-16:00; Tu off']) {
    assert.deepEqual(week(hours)[1], { day: 'Tuesday', hours: 'Closed' });
  }
  assert.deepEqual(week('24/7'), []);
});

test('skips a holiday next to a weekend', () => {
  // Good Friday, then the fourth Saturday, then Sunday.
  assert.equal(statusAt(BANK_WITH_HOLIDAYS, '2027-03-25T17:00'), 'Closed · opens Monday at 10 am');
});

test('finishes an overnight shift on a holiday', () => {
  assert.equal(statusAt('Mo-Su 14:00-02:00; PH off', '2027-01-26T01:00'), 'Open · closes at 2 am');
});

test('keeps usual hours in a year the list does not cover', () => {
  assert.equal(statusAt(BANK_WITH_HOLIDAYS, '2028-01-26T11:00'), 'Open · closes at 4 pm');
});
