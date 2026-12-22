import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { eventCalendar } from '../src/calendar.ts';
import { CATEGORIES } from '../src/categories.ts';
import { categoriesJson, checkedPlaces, eventFiles } from '../src/public-data.ts';

test('categories.json has every category, with its label and colour', () => {
  const list = categoriesJson();
  assert.deepEqual(
    list.map((c) => c.key),
    Object.keys(CATEGORIES),
  );
  for (const c of list) {
    const info = CATEGORIES[c.key as keyof typeof CATEGORIES];
    assert.equal(c.label, info.label);
    assert.equal(c.color, info.color);
  }
});

test('publishes the real places file unchanged', () => {
  const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
  assert.equal(checkedPlaces(text), text);
});

test('refuses to publish broken place data', () => {
  assert.throws(() => checkedPlaces('{"type":"Feature"}'));
  assert.throws(() => checkedPlaces('not json'));
});

const point = (id: string, name: string, lon: number) => ({
  type: 'Feature',
  properties: { id, name, category: 'academic' },
  geometry: { type: 'Point', coordinates: [lon, 29.865] },
});
const places = JSON.stringify({
  type: 'FeatureCollection',
  features: [point('hall', 'Hall, A; B', 77.895), point('library', 'Library', 77.899)],
});
const site = 'https://example.org/map/';
const now = new Date('2026-12-01T00:00:00Z');
const publish = (events: unknown, at = now) => eventFiles(JSON.stringify(events), places, site, at);
const unfold = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n');
const count = (lines: string[], line: string) => lines.filter((l) => l === line).length;

const openMic = {
  id: 'open-mic',
  title: 'Open mic',
  place: 'library',
  start: '2026-12-19T23:30+05:30',
  end: '2026-12-20T01:30+05:30',
  url: 'https://example.org/open-mic',
};
const quiz = { id: 'quiz', title: 'Quiz', place: 'hall', start: '2026-12-21T09:00+05:30', end: '2026-12-21T10:00+05:30' };

test('no events still gives a valid list and calendar', () => {
  const files = publish([]);
  assert.deepEqual(JSON.parse(files['events.json']), []);
  const lines = unfold(files['events.ics']);
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.deepEqual(lines.slice(-2), ['END:VCALENDAR', '']);
  assert.equal(count(lines, 'BEGIN:VEVENT'), 0);
  // A calendar with no component at all isn't valid.
  assert.equal(count(lines, 'BEGIN:VTIMEZONE'), 1);
  assert.equal(count(lines, 'END:VTIMEZONE'), 1);
});

test('events.json preserves IDs and adds the venue name and map link', () => {
  assert.deepEqual(JSON.parse(publish([openMic, quiz])['events.json']), [
    { ...openMic, venue: 'Library', placeUrl: site + '#library' },
    { ...quiz, venue: 'Hall, A; B', placeUrl: site + '#hall' },
  ]);
});

test('events.ics holds every event in one calendar, in UTC', () => {
  const lines = unfold(publish([openMic, quiz])['events.ics']);
  assert.equal(count(lines, 'BEGIN:VCALENDAR'), 1);
  assert.equal(count(lines, 'END:VCALENDAR'), 1);
  assert.equal(count(lines, 'BEGIN:VEVENT'), 2);
  assert.equal(count(lines, 'END:VEVENT'), 2);
  for (const line of [
    'DTSTART:20261219T180000Z',
    'DTEND:20261219T200000Z',
    'DTSTART:20261221T033000Z',
    'LOCATION:Library',
    'LOCATION:Hall\\, A\\; B',
  ]) {
    assert.equal(count(lines, line), 1, line);
  }
});

test('events keep their own UID between builds, the same one "Add to calendar" uses', () => {
  const uids = (ics: string) => unfold(ics).filter((line) => line.startsWith('UID:'));
  const first = uids(publish([openMic, quiz])['events.ics']);
  assert.equal(new Set(first).size, 2);
  assert.deepEqual(uids(publish([openMic, quiz], new Date('2027-01-01T00:00:00Z'))['events.ics']), first);
  assert.deepEqual(uids(eventCalendar(quiz, 'Hall', site + '#hall', now)), [first[1]]);
});

test('keeps the event UID while publishing corrected title, time and venue', () => {
  const original = unfold(publish([quiz])['events.ics']);
  const corrected = { ...quiz, title: 'Campus quiz', start: '2026-12-21T09:15+05:30', place: 'library' };
  const feed = unfold(publish([corrected])['events.ics']);
  const download = unfold(eventCalendar(corrected, 'Library', site + '#library', now));
  const uid = (lines: string[]) => lines.find((line) => line.startsWith('UID:'));

  assert.ok(uid(original));
  assert.equal(uid(feed), uid(original));
  assert.equal(uid(download), uid(feed));
  for (const line of ['SUMMARY:Campus quiz', 'DTSTART:20261221T034500Z', 'LOCATION:Library']) {
    assert.ok(feed.includes(line), line);
    assert.ok(download.includes(line), line);
  }
});

test('special characters in titles survive in both files', () => {
  const title = 'Music, art; "Q&A" \\ <b>\nसंगीत 🎵 ' + 'संध्या '.repeat(20).trim();
  const files = publish([{ ...openMic, title }, quiz]);
  assert.equal(JSON.parse(files['events.json'])[0].title, title);
  const escaped = title.replace(/[\\,;]/g, '\\$&').replace('\n', '\\n');
  assert.equal(count(unfold(files['events.ics']), 'SUMMARY:' + escaped), 1);
  for (const line of files['events.ics'].split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
});

test('refuses to publish broken event data', () => {
  assert.throws(() => publish([{ ...quiz, place: 'nowhere' }]), /data\/events\.json has problems:\nEvent 1: "place"/);
  assert.throws(() => publish([{ ...quiz, end: quiz.start }]), /"end" must be after "start"/);
  assert.throws(() => publish({}));
  assert.throws(() => eventFiles('not json', places, site, now));
  assert.throws(() => eventFiles('[]', '{"type":"Feature"}', site, now));
});
