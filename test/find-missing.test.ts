import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Place } from '../src/places.ts';
import { fetchCampus, findMissing, formatReport, validateIgnored } from '../scripts/find-missing.ts';
import type { OsmElement } from '../scripts/osm-place.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
// Real features from one saved response, trimmed to the cases below.
const saved: OsmElement[] = read('./fixtures/osm-campus.json').elements;
const library: Place = {
  type: 'Feature',
  properties: { id: 'central-library', name: 'Mahatma Gandhi Central Library', category: 'academic', osm: 'way/289730185' },
  geometry: { type: 'Point', coordinates: [77.894801, 29.865321] },
};
const lodge = { 'node/3762352536': 'A private home.' };

function find(extra: OsmElement[] = [], places = [library], ignored = {}) {
  return findMissing([...saved, ...extra], places, ignored);
}
const names = (result: ReturnType<typeof find>) => result.missing.map(({ name }) => name);
const point = (id: number, name: string, tags = {}): OsmElement =>
  ({ type: 'node', id, lon: 77.8962, lat: 29.8664, tags: { name, ...tags } });

test('lists only what a person should review, and says what it left out', () => {
  const result = find([], [library], lodge);
  assert.deepEqual(names(result), ['Alpaahar', 'Earthquake Engineering Department', 'Khosla International House', 'Vigyan Bhawan']);
  assert.deepEqual(Object.fromEntries(result.skipped), {
    'whole areas': 1, 'roads and paths': 2, lawns: 1, 'single hostel blocks': 1, rooms: 1, 'private homes': 1,
    'in data/osm-ignored.json': 1,
  });
});

test('ignores a feature only while it is in the file', () => {
  assert.ok(names(find()).includes("Director's Lodge"));
  assert.ok(!names(find([], [library], lodge)).includes("Director's Lodge"));
});

test('knows a second feature for a place by its name and position together', () => {
  // The saved response has the library building and two more points, LIBRARY and NEW LIBRARY.
  assert.equal(names(find()).filter(name => /library/i.test(name)).length, 0);
  assert.deepEqual(names(find([], [])).filter(name => /library/i.test(name)), ['LIBRARY', 'Mahatma Gandhi Central Library IIT Roorkee']);
  // The same name elsewhere is another place, and so is another name at the same spot.
  assert.ok(names(find([point(1, 'Library')])).includes('Library'));
  const inside = { ...point(1, 'Library Cafe', { amenity: 'cafe' }), lon: 77.894801, lat: 29.865321 };
  assert.ok(names(find([inside])).includes('Library Cafe'));
});

test('does not bring back the other buildings of a place that was added with one', () => {
  const vigyan: Place = {
    type: 'Feature',
    properties: { id: 'vigyan-bhawan', name: 'Vigyan Bhawan', category: 'bhawan', osm: 'way/1221672740' },
    geometry: { type: 'Point', coordinates: [77.9, 29.863] },
  };
  assert.ok(!names(find([], [library, vigyan])).includes('Vigyan Bhawan'));
});

test('skips features linked through osm or buildings', () => {
  const vigyan: Place = {
    type: 'Feature',
    properties: { id: 'vigyan', name: 'Another name', category: 'bhawan', osm: 'node/1', buildings: ['way/1221672740', 'way/1221672742'] },
    geometry: { type: 'Point', coordinates: [77.9, 29.863] },
  };
  const { missing } = find([], [library, vigyan]);
  assert.deepEqual(missing.find(({ name }) => name === 'Vigyan Bhawan')?.refs, ['way/1221672743']);
});

test('joins features with the same name, with the building before its grounds', () => {
  const { missing } = find();
  const refs = (name: string) => missing.find(place => place.name === name)?.refs;
  assert.deepEqual(refs('Vigyan Bhawan'), ['way/1221672740', 'way/1221672742', 'way/1221672743']);
  assert.deepEqual(refs('Earthquake Engineering Department'), ['way/408272803', 'way/1221528046']);
});

test('groups by likely category, and leaves an unclear one to the reviewer', () => {
  const report = formatReport(find([
    point(1, 'Rajiv Bhawan Canteen'), point(2, 'Azad Bhawan Stationery', { shop: 'stationery' }),
    point(3, 'Clinic', { amenity: 'clinic' }), point(4, 'ATM', { amenity: 'atm' }),
    point(5, 'Tennis Grounds', { leisure: 'sports_centre' }), point(6, 'Statue', { tourism: 'artwork' }),
    point(7, 'E-rickshaw Stand', { amenity: 'taxi' }),
  ]));
  const commands = [...report.matchAll(/npm run add-place -- (\S+) --category (\S+)/g)].map(([, ref, category]) => `${ref} ${category}`);
  for (const expected of [
    'node/1 food', 'node/2 shops', 'node/3 health', 'node/4 services', 'node/5 sports', 'node/6 landmark', 'node/7 transport',
    'way/1221672740 bhawan', 'way/408272803 academic', 'way/389670558 CATEGORY',
  ]) assert.ok(commands.includes(expected), expected);
  assert.match(report, /## Bhawan \(1\)\n\nVigyan Bhawan\n {2}https:\/\/www\.openstreetmap\.org\/way\/1221672740\n/);
});

test('leaves out places off campus and names that would control the terminal', () => {
  assert.ok(!names(find()).includes('Rabindranath Tagore Auditorium'));
  assert.ok(names(find([point(1, 'Kiosk\u001b[2J')])).includes('Kiosk [2J'));
});

test('copes with a relation whose members are all outside the response', () => {
  const relation: OsmElement = { type: 'relation', id: 1, tags: { name: 'Far away' }, members: [{ type: 'way', ref: 999, role: 'outer' }] };
  assert.ok(!names(find([relation])).includes('Far away'));
});

test('asks once, and never mistakes an outage for a finished map', async () => {
  let requests = 0;
  const reply = (response: () => Response): typeof fetch => async (_, init) => {
    requests++;
    assert.match(new Headers(init?.headers).get('user-agent')!, /Naksha/);
    return response();
  };
  assert.equal((await fetchCampus(reply(() => Response.json({ elements: saved })))).length, saved.length);
  assert.equal(requests, 1);
  await assert.rejects(fetchCampus(reply(() => new Response(null, { status: 503 }))), /503/);
  await assert.rejects(fetchCampus(reply(() => new Response('<html>busy</html>'))), SyntaxError);
  await assert.rejects(fetchCampus(reply(() => Response.json({}))), /invalid/);
  await assert.rejects(fetchCampus(reply(() => Response.json({ elements: [] }))), /incomplete/);
  await assert.rejects(fetchCampus(async () => { throw new TypeError('fetch failed'); }), /fetch failed/);
});

test('every ignored feature has a valid reference and a reason', () => {
  validateIgnored(read('../data/osm-ignored.json'));
  assert.throws(() => validateIgnored({ 'node/1': ' ' }), /needs a reason/);
  assert.throws(() => validateIgnored({ library: 'Not a reference.' }), /Invalid OpenStreetMap reference/);
});
