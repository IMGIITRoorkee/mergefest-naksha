import assert from 'node:assert/strict';
import test from 'node:test';
import { checkHolidays, findHoliday, formatHolidayNotice, type Holiday } from '../src/holidays.ts';
import { resolveViewTime } from '../src/preview-time.ts';

const SAMPLE_HOLIDAYS: Holiday[] = [
  { date: '2026-12-25', name: 'Christmas Day' },
  { date: '2027-01-26', name: 'Republic Day' },
  { date: '2027-03-23', name: 'Holi' },
  { date: '2027-03-24', name: 'Holi' },
];

test('accepts a good list', () => {
  assert.deepEqual(checkHolidays([{ date: '2027-01-26', name: 'Republic Day' }]), []);
});

test('rejects dates that do not exist or are written wrongly', () => {
  for (const date of ['2027-02-30', '2027-13-01', '26-01-2027', '2027-1-26']) {
    assert.equal(checkHolidays([{ date, name: 'Holiday' }]).length, 1, date);
  }
});

test('says which entry is wrong', () => {
  const errors = checkHolidays([
    { date: '2027-01-26', name: 'Republic Day' },
    { date: '2027-01-26', name: '' },
  ]);
  assert.deepEqual(errors, ['Holiday 2: "name" is missing.', 'Holiday 2: 2027-01-26 is listed twice.']);
});

test('returns null on regular weekdays and weekends not in holidays', () => {
  assert.equal(findHoliday('2026-12-18', SAMPLE_HOLIDAYS), undefined); // Friday
  assert.equal(formatHolidayNotice('2026-12-18', SAMPLE_HOLIDAYS), null);
  assert.equal(formatHolidayNotice('2026-12-19', SAMPLE_HOLIDAYS), null); // Saturday
  assert.equal(formatHolidayNotice('2026-12-20', SAMPLE_HOLIDAYS), null); // Sunday
});

test('formats notice for single-day holidays', () => {
  assert.equal(
    formatHolidayNotice('2026-12-25', SAMPLE_HOLIDAYS),
    'Institute holiday today: Christmas Day — office and bank hours follow holiday rules',
  );
  assert.equal(
    formatHolidayNotice('2027-01-26', SAMPLE_HOLIDAYS),
    'Institute holiday today: Republic Day — office and bank hours follow holiday rules',
  );
});

test('formats notice across consecutive multi-day holiday breaks', () => {
  assert.equal(
    formatHolidayNotice('2027-03-23', SAMPLE_HOLIDAYS),
    'Institute holiday today: Holi — office and bank hours follow holiday rules',
  );
  assert.equal(
    formatHolidayNotice('2027-03-24', SAMPLE_HOLIDAYS),
    'Institute holiday today: Holi — office and bank hours follow holiday rules',
  );
  assert.equal(formatHolidayNotice('2027-03-25', SAMPLE_HOLIDAYS), null);
});

test('resolveViewTime drives holiday notice with ?time= > ?date= > live precedence', () => {
  const regularDay = Date.parse('2026-12-26T10:00:00+05:30');
  const republicDay = Date.parse('2027-01-26T10:00:00+05:30');
  const christmasDay = Date.parse('2026-12-25T10:00:00+05:30');

  // ?time= on a holiday shows that holiday even when live clock is a regular day.
  assert.equal(
    formatHolidayNotice(resolveViewTime(null, republicDay, regularDay).day, SAMPLE_HOLIDAYS),
    'Institute holiday today: Republic Day — office and bank hours follow holiday rules',
  );

  // ?time= on a holiday overrides ?date= on a different holiday.
  assert.equal(
    formatHolidayNotice(resolveViewTime('2026-12-25', republicDay, regularDay).day, SAMPLE_HOLIDAYS),
    'Institute holiday today: Republic Day — office and bank hours follow holiday rules',
  );

  // ?time= on a regular day suppresses a ?date= or live-clock holiday.
  assert.equal(
    formatHolidayNotice(resolveViewTime('2027-01-26', regularDay, christmasDay).day, SAMPLE_HOLIDAYS),
    null,
  );

  // Clearing previewTime falls back to previewDay, then live clock.
  assert.equal(
    formatHolidayNotice(resolveViewTime('2027-01-26', null, regularDay).day, SAMPLE_HOLIDAYS),
    'Institute holiday today: Republic Day — office and bank hours follow holiday rules',
  );
  assert.equal(
    formatHolidayNotice(resolveViewTime(null, null, christmasDay).day, SAMPLE_HOLIDAYS),
    'Institute holiday today: Christmas Day — office and bank hours follow holiday rules',
  );
});
