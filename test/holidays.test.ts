import assert from 'node:assert/strict';
import test from 'node:test';
import { checkHolidays } from '../src/holidays.ts';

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
