import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkClosures, closedHeading, closedNote, closureRows, isClosedAt, type Closure } from '../src/closures.ts';
import { eventsOnDay, eventsToShow, groupByPlace, nextChange } from '../src/events.ts';
import type { Place } from '../src/places.ts';
import { resolveTodayList } from '../src/today-list.ts';

const at = (iso: string) => Date.parse(iso);
const IDS = new Set(['main-gate', 'century-gate']);

// Made-up closures: the issue asks for no real ones. They have no id, as in closures.json.
const gate = {
  title: 'Made-up gate closure',
  place: 'main-gate',
  start: '2026-12-20T08:00+05:30',
  end: '2026-12-20T20:00+05:30',
  reason: 'Made-up reason',
} as Closure;
const fest = {
  title: 'Made-up fest closure',
  place: 'century-gate',
  start: '2026-12-19T08:00+05:30',
  end: '2026-12-21T18:00+05:30',
  reason: 'Made-up fest',
  url: 'https://example.com/notice',
} as Closure;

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

test('resolving the closed list prefers previewTime over previewDay and live time', () => {
  const liveNow = at('2026-12-18T12:00+05:30');
  const activeAt = at('2026-12-20T12:00+05:30');
  const upcomingAt = at('2026-12-20T06:00+05:30');
  const endedAt = at('2026-12-20T21:00+05:30');

  const active = resolveTodayList([gate], null, activeAt, liveNow);
  assert.deepEqual(active.shown, [gate]);
  assert.equal(active.headingDay, '2026-12-20');
  assert.equal(active.noteNow, activeAt);
  assert.equal(active.isLive, false);
  assert.equal(closedHeading(active.headingDay), 'Closed Sun, 20 Dec');
  assert.equal(closureRows(active.shown, PLACES, active.noteNow)[0]!.time, 'Closed until 8:00 pm');

  const upcoming = resolveTodayList([gate], null, upcomingAt, liveNow);
  assert.deepEqual(upcoming.shown, [gate]);
  assert.equal(upcoming.headingDay, '2026-12-20');
  assert.equal(upcoming.noteNow, upcomingAt);
  assert.equal(upcoming.isLive, false);
  assert.equal(closureRows(upcoming.shown, PLACES, upcoming.noteNow)[0]!.time, 'Closed from 8:00 am');
  assert.equal(isClosedAt([gate], upcomingAt), false);

  const ended = resolveTodayList([gate], null, endedAt, liveNow);
  assert.deepEqual(ended.shown, []);
  assert.equal(ended.isLive, false);

  // Combined previewDay + previewTime: previewTime wins in both directions.
  const timeHidesDate = resolveTodayList([gate], '2026-12-20', at('2026-12-21T12:00+05:30'), liveNow);
  assert.deepEqual(timeHidesDate.shown, []);
  assert.equal(timeHidesDate.headingDay, '2026-12-21');
  assert.equal(timeHidesDate.isLive, false);

  const timeOverridesDate = resolveTodayList([gate], '2026-12-21', activeAt, liveNow);
  assert.deepEqual(timeOverridesDate.shown, [gate]);
  assert.equal(timeOverridesDate.headingDay, '2026-12-20');
  assert.equal(timeOverridesDate.noteNow, activeAt);
  assert.equal(timeOverridesDate.isLive, false);

  // Standalone previewDay keeps full-day wording and pauses live refresh.
  const dayOnly = resolveTodayList([gate], '2026-12-20', null, liveNow);
  assert.deepEqual(dayOnly.shown, [gate]);
  assert.equal(dayOnly.headingDay, '2026-12-20');
  assert.equal(dayOnly.noteNow, null);
  assert.equal(dayOnly.isLive, false);
  assert.equal(closureRows(dayOnly.shown, PLACES, dayOnly.noteNow)[0]!.time, 'Closed 8:00 am – 8:00 pm');

  // Live mode uses liveNow and keeps auto-refresh enabled.
  const live = resolveTodayList([gate], null, null, at('2026-12-20T12:00+05:30'));
  assert.deepEqual(live.shown, [gate]);
  assert.equal(live.headingDay, null);
  assert.equal(live.noteNow, at('2026-12-20T12:00+05:30'));
  assert.equal(live.isLive, true);
  assert.equal(closedHeading(live.headingDay), 'Closed today');
});