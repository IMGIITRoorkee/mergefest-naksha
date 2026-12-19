import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeDigipin, encodeDigipin, formatDigipin, parseDigipin } from '../src/digipin.ts';

// India Post's technical document works this one through level by level:
// Dak Bhawan, New Delhi (28.622788° N, 77.213033° E) is 39J 49L L8T4.
// https://github.com/INDIAPOST-gov/digipin/blob/main/docs/DIGIPIN_Technical_Document.md
test('Dak Bhawan has the DIGIPIN from India Post\'s technical document', () => {
  assert.equal(encodeDigipin(28.622788, 77.213033), '39J49LL8T4');
});

// Places from data/places.geojson, with the codes India Post's own tool gave
// for their coordinates (https://dac.indiapost.gov.in/mydigipin/home, "Search Location")
const CAMPUS_SPOTS = [
  { name: 'James Thomason Building', lat: 29.864672, lng: 77.896574, code: 'CPM235KFF5' },
  { name: 'Mahatma Gandhi Central Library', lat: 29.865321, lng: 77.894801, code: 'CPM2347KTP' },
  { name: 'New Lecture Hall Complex', lat: 29.86481, lng: 77.893855, code: 'CPM2342TL6' },
  { name: 'Rajendra Bhawan', lat: 29.871003, lng: 77.894032, code: 'CPM233P85J' },
  { name: 'Institute Hospital', lat: 29.861833, lng: 77.893005, code: 'CPM234P329' },
  { name: 'Main Gate', lat: 29.865426, lng: 77.889353, code: 'CPM234J6LF' },
];

for (const { name, lat, lng, code } of CAMPUS_SPOTS) {
  test(`${name} encodes to ${code} and decodes back to the same spot`, () => {
    assert.equal(encodeDigipin(lat, lng), code);
    const area = decodeDigipin(code)!;
    // The spot is inside the cell, and the centre is within the ~4 m cell.
    assert.ok(area.south <= lat && lat <= area.north && area.west <= lng && lng <= area.east);
    assert.ok(Math.abs(area.lat - lat) < 0.00002 && Math.abs(area.lng - lng) < 0.00002);
    assert.equal(encodeDigipin(area.lat, area.lng), code);
  });
}

test('a cell is about 4 m across, as India Post says', () => {
  const area = decodeDigipin('CPM235JLKL')!;
  const heightMeters = (area.north - area.south) * 111_320;
  assert.ok(heightMeters > 3.5 && heightMeters < 4, `${heightMeters} m`);
});

test('the centre of every cell encodes back to its own code', () => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const lat = 2.5 + random() * 36;
    const lng = 63.5 + random() * 36;
    const code = encodeDigipin(lat, lng)!;
    const area = decodeDigipin(code)!;
    assert.equal(encodeDigipin(area.lat, area.lng), code);
    assert.ok(area.south <= lat && lat <= area.north && area.west <= lng && lng <= area.east);
  }
});

test('spots outside the area DIGIPIN covers have no code', () => {
  assert.equal(encodeDigipin(51.5, -0.12), undefined);
  assert.equal(encodeDigipin(2.4, 77), undefined);
  assert.equal(encodeDigipin(Number.NaN, 77), undefined);
});

test('codes are read with any case, spaces or hyphens', () => {
  for (const typed of ['39J49LL8T4', '39j 49l l8t4', '39J-49L-L8T4', '  39J 49L L8T4 ']) {
    assert.equal(parseDigipin(typed), '39J49LL8T4');
  }
  assert.equal(formatDigipin('CPM2347KTP'), 'CPM 2347 KTP');
});

test('anything that isn\'t a code is refused', () => {
  // Too short, too long, 0 and 1 and letters DIGIPIN doesn't use, other punctuation.
  for (const typed of ['39J49LL8T', '39J49LL8T44', '39J49LL8T0', '39J49LL8T1', '39J49LL8TA', '39J.49L.L8T4', '']) {
    assert.equal(parseDigipin(typed), undefined, typed);
    assert.equal(decodeDigipin(typed), undefined, typed);
  }
});
