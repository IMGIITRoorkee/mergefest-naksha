import assert from 'node:assert/strict';
import test from 'node:test';
import type { Holiday } from '../src/holidays.ts';
import { getOpeningStatus, parseOpeningHours } from '../src/opening-hours.ts';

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

test('leaves places without PH open on holidays', () => {
  assert.equal(statusAt(BANK, '2027-01-26T11:00'), 'Open · closes at 4 pm');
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
