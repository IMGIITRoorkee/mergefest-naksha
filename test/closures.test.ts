import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkClosures, closedHeading, closedNote, closureRows, closuresOnDay, isClosedAt, type Closure, type RoadClosure } from '../src/closures.ts';
import { roadFeatures } from '../src/closed-roads.ts';
import { isInsideCampus, type LngLat } from '../src/campus.ts';
import { eventsOnDay, eventsToShow, groupByPlace, nextChange } from '../src/events.ts';
import type { Place } from '../src/places.ts';

const at = (iso: string) => Date.parse(iso);
const IDS = new Set(['main-gate', 'century-gate']);

// Made-up closures: the issue asks for no real ones. They have no id, as in closures.json.
const gate = {
  title: 'Made-up gate closure',
  place: 'main-gate',
  start: '2026-12-20T08:00+05:30',
  end: '2026-12-20T20:00+05:30',
  reason: 'Made-up reason',
} satisfies Closure;
const fest = {
  title: 'Made-up fest closure',
  place: 'century-gate',
  start: '2026-12-19T08:00+05:30',
  end: '2026-12-21T18:00+05:30',
  reason: 'Made-up fest',
  url: 'https://example.com/notice',
} satisfies Closure;

function place(id: string, name: string): Place {
  return { type: 'Feature', properties: { id, name, category: 'landmark' }, geometry: { type: 'Point', coordinates: [77.89, 29.866] } };
}
const PLACES = [place('main-gate', 'Main Gate'), place('century-gate', 'Century Gate')];

test('the real closures file is valid', () => {
  const closures = JSON.parse(readFileSync(new URL('../data/closures.json', import.meta.url), 'utf8')) as unknown;
  assert.deepEqual(checkClosures(closures, IDS), []);
});

test('accepts a good list, with or without a link', () => {
  assert.deepEqual(checkClosures([gate, fest], IDS), []);
  assert.deepEqual(checkClosures([], IDS), []);
});

test('rejects what is not a list, and items that are not objects', () => {
  assert.equal(checkClosures({}, IDS).length, 1);
  assert.match(checkClosures(['gate'], IDS)[0]!, /Closure 1: must be an object/);
});

test('a reason is required', () => {
  assert.deepEqual(checkClosures([{ ...gate, reason: ' ' }], IDS), ['Closure 1: "reason" is missing.']);
  const { reason: _reason, ...noReason } = gate;
  assert.deepEqual(checkClosures([noReason], IDS), ['Closure 1: "reason" is missing.']);
});

test('says which closure is wrong and why', () => {
  const errors = checkClosures(
    [gate, { ...gate, place: 'nowhere' }, { ...gate, start: '2026-02-30T08:00+05:30' }, { ...gate, end: gate.start }, { ...gate, url: 'http://example.com' }, { ...gate, colour: 'red' }],
    IDS,
  );
  assert.equal(errors.length, 5);
  assert.match(errors[0]!, /Closure 2: "place" must be the id of a place/);
  assert.match(errors[1]!, /Closure 3: "start" must be a real date/);
  assert.match(errors[2]!, /Closure 4: "end" must be after "start"/);
  assert.match(errors[3]!, /Closure 5: "url" must be a link that starts with https/);
  assert.match(errors[4]!, /Closure 6: unknown property "colour"/);
});

test('shows closures with the same rules as events: now, later today, several days and ended', () => {
  const evening = { ...gate, title: 'Later', start: '2026-12-20T18:00+05:30', end: '2026-12-20T22:00+05:30' };
  const done = { ...gate, title: 'Done', start: '2026-12-20T06:00+05:30', end: '2026-12-20T07:00+05:30' };
  const shown = eventsToShow([evening, fest, gate, done], at('2026-12-20T12:00+05:30'));
  assert.deepEqual(shown.map((closure) => closure.title), [fest.title, gate.title, 'Later']);
  assert.equal(shown[0]!.reason, 'Made-up fest');
  assert.deepEqual(eventsOnDay([gate, fest], '2026-12-21').map((closure) => closure.title), [fest.title]);
  assert.deepEqual(eventsOnDay([gate, fest], '2026-12-22'), []);
});

test('a gate with no opening hours is still closed, found by its place id', () => {
  const byPlace = groupByPlace(eventsToShow([gate, fest], at('2026-12-20T12:00+05:30')));
  assert.equal(byPlace.get('main-gate')![0]!.reason, 'Made-up reason');
  assert.equal(byPlace.has('central-library'), false);
});

test('the map next updates when a closure starts or ends', () => {
  assert.equal(nextChange([gate], at('2026-12-20T07:00+05:30')), at('2026-12-20T08:00+05:30'));
  assert.equal(nextChange([gate], at('2026-12-20T12:00+05:30')), at('2026-12-20T20:00+05:30'));
});

test('the note says until when, or from when before it starts', () => {
  assert.equal(closedNote(gate, at('2026-12-20T12:00+05:30')), 'Closed until 8:00 pm');
  assert.equal(closedNote(fest, at('2026-12-20T12:00+05:30')), 'Closed until Mon, 21 Dec, 6:00 pm');
  assert.equal(closedNote(gate, at('2026-12-20T06:00+05:30')), 'Closed from 8:00 am');
  assert.equal(closedNote(fest, at('2026-12-18T12:00+05:30')), 'Closed from Sat, 19 Dec, 8:00 am');
});

test('previewing another day shows the whole time', () => {
  assert.equal(closedNote(gate, null), 'Closed 8:00 am – 8:00 pm');
  assert.equal(closedNote(fest, null), 'Closed Sat, 19 Dec, 8:00 am – Mon, 21 Dec, 6:00 pm');
});

test('the list heading says which day it shows', () => {
  assert.equal(closedHeading(null), 'Closed today');
  assert.equal(closedHeading('2026-12-21'), 'Closed Mon, 21 Dec');
});

test('rows give the place name and the note, and keep a closure whose place is gone', () => {
  const [row, gone] = closureRows([gate, { ...gate, place: 'old-gate' }], PLACES, at('2026-12-20T12:00+05:30'));
  assert.deepEqual([row!.title, row!.placeName, row!.time, row!.onNow], [gate.title, 'Main Gate', 'Closed until 8:00 pm', false]);
  assert.equal(gone!.placeName, undefined);
});


test('a place is closed only while a closure is on, so not before it starts or after it ends', () => {
  assert.equal(isClosedAt([gate], at('2026-12-20T07:59+05:30')), false);
  assert.equal(isClosedAt([gate], at('2026-12-20T08:00+05:30')), true);
  assert.equal(isClosedAt([gate, fest], at('2026-12-20T20:00+05:30')), true);
  assert.equal(isClosedAt([gate], at('2026-12-20T20:00+05:30')), false);
  assert.equal(isClosedAt([], at('2026-12-20T12:00+05:30')), false);
});

const stretch: RoadClosure = {
  title: 'Thomson Marg, first bend',
  line: [[77.8934776, 29.8659968], [77.8943896, 29.8659352]],
  start: '2026-12-20T23:30+05:30',
  end: '2026-12-21T01:00+05:30',
  reason: 'Example resurfacing',
};

test('a closure targets either a named place or an ordered line of campus points', () => {
  assert.deepEqual(checkClosures([gate, stretch], IDS), []);
  const { line, ...notice } = stretch;
  for (const invalid of [notice, { ...stretch, place: 'main-gate' }]) {
    assert.match(checkClosures([invalid], IDS)[0]!, /exactly one/);
  }
  for (const invalid of [null, [], [line[0]], [line[0], line[0]], [null, line[1]], [[1, 2, 3], line[1]],
    [[NaN, 29.866], line[1]], [[1e308, 29.866], line[1]], [[29.866, 77.89], line[1]], [line[0], [77.85, 29.866]]]) {
    assert.match(checkClosures([{ ...notice, line: invalid }], IDS)[0]!, /"line"/);
  }
});

test('two on-campus points can cross a corner outside the actual boundary', () => {
  const line: LngLat[] = [[77.8905, 29.8686], [77.8921, 29.8686]];
  assert.ok(line.every(isInsideCampus));
  assert.match(checkClosures([{ ...stretch, line }], IDS)[0]!, /segment 1 leaves campus/);
});

test('road notices span both dates until the exclusive end, without closing a place', () => {
  const second = { ...stretch, end: '2026-12-21T00:00+05:30', reason: 'Example parade' };
  assert.deepEqual(closuresOnDay([stretch, second], '2026-12-20'), [second, stretch]);
  assert.deepEqual(closuresOnDay([stretch, second], '2026-12-21'), [stretch]);
  assert.deepEqual(eventsToShow([stretch, second], at(second.end)), [stretch]);
  assert.deepEqual(eventsToShow([stretch], at(stretch.end)), []);
  const mixed: Closure[] = [stretch, gate, second];
  assert.deepEqual([...groupByPlace(mixed)], [['main-gate', [gate]]]);
  let selected: RoadClosure | undefined;
  const rows = closureRows(mixed, PLACES, null, road => { selected = road; });
  rows[2]!.choose!();
  assert.equal(selected, second);
  assert.equal(rows[1]!.choose, undefined);
});

test('draw only the supplied stretch and its two ends, preserving bends and selection', () => {
  const longer: RoadClosure = { ...stretch, line: [...stretch.line, [77.8944214, 29.8655362]] };
  const { features } = roadFeatures([stretch, longer], longer);
  assert.deepEqual(features.map(f => f.geometry), [
    { type: 'MultiLineString', coordinates: [stretch.line] },
    { type: 'MultiPoint', coordinates: stretch.line },
    { type: 'MultiLineString', coordinates: [longer.line] },
    { type: 'MultiPoint', coordinates: [longer.line[0], longer.line[2]] },
  ]);
  assert.deepEqual(features.map(f => f.properties?.selected), [false, false, true, true]);
});
