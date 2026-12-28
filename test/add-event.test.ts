import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { formatEvents, roorkeeTime, suggestPlaces } from '../scripts/event-data.ts';
import { checkEvents } from '../src/events.ts';

const event = { id: 'open-mic', title: 'Open mic', place: 'hall', start: '2026-12-20T18:00+05:30', end: '2026-12-20T20:00+05:30' };
const ids = new Set(['hall', 'lab']);

test('Roorkee times keep their local date and use the IST offset', () => {
  assert.equal(roorkeeTime('2028-02-29 00:15', 'start'), '2028-02-29T00:15+05:30');
  for (const value of ['2026-02-29 14:00', '2026-12-20 24:00', '2026-12-20 10:00Z']) {
    assert.throws(() => roorkeeTime(value, 'start'), /--start/);
  }
});

test('suggestions include tied closest ids and ignore case', () => {
  assert.deepEqual(suggestPlaces('HALLL', ids), ['hall']);
  assert.deepEqual(suggestPlaces('lab', new Set(['lad', 'cab', 'hall'])), ['lad', 'cab']);
  assert.deepEqual(suggestPlaces('lab', new Set()), []);
});

test('duplicates use the instant, title and venue, regardless of end time', () => {
  const repeat = { ...event, id: 'repeat', start: '2026-12-20T12:30Z', end: '2026-12-20T14:00Z' };
  assert.match(checkEvents([event, repeat], ids).join(), /same title, place and start/);
  assert.deepEqual(checkEvents([event, { ...event, id: 'lab', place: 'lab' }, { ...event, id: 'talk', title: 'Talk' },
    { ...event, id: 'later', start: '2026-12-20T19:00+05:30' }], ids), []);
});

test('layout sorts by instant, place and title without mutating the input', () => {
  const later = { ...event, start: '2026-12-20T13:00Z' };
  const lab = { ...event, place: 'lab' };
  const art = { ...event, title: 'Art' };
  const input = [later, lab, event, art];
  const text = formatEvents(input);
  assert.deepEqual(JSON.parse(text), [art, event, lab, later]);
  assert.equal(input[0], later);
  assert.equal(text.trim().split('\n').length, 6);
  assert.equal(formatEvents(JSON.parse(text)), text);
  assert.equal(formatEvents([]), '[]\n');
});

test('add-event writes only after validation and preserves unrelated entries', t => {
  const root = mkdtempSync(join(tmpdir(), 'naksha-events-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'src', 'data']) mkdirSync(join(root, dir));
  for (const path of ['package.json', 'scripts/add-event.ts', 'scripts/event-data.ts', 'src/events.ts', 'src/text-en.ts',
    'src/building-use.ts', 'src/categories.ts']) {
    copyFileSync(new URL('../' + path, import.meta.url), join(root, path));
  }
  const features = [...ids].map(id => ({ properties: { id } }));
  writeFileSync(join(root, 'data/places.geojson'), JSON.stringify({ features }));
  const file = join(root, 'data/events.json');
  const original = formatEvents([event]);
  writeFileSync(file, original);
  function run(place: string, start: string, ...extra: string[]) {
    return spawnSync(process.execPath, ['scripts/add-event.ts', '--title', event.title, '--place', place,
      '--start', start, '--end', '2026-12-20 20:00', ...extra], { cwd: root, encoding: 'utf8' });
  }
  const start = '2026-12-20 18:00';
  for (const [result, message] of [
    [run('hal', start), /Did you mean hall/],
    [run('lab', '2026-02-30 12:00'), /--start/],
    [run('lab', '2026-12-20 21:00'), /after/],
    [run('lab', start, '--url', 'http://example.org'), /https/],
    [run('hall', start), /duplicate/],
  ] as const) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(readFileSync(file, 'utf8'), original);
  }
  const url = 'https://example.org';
  const result = run('lab', start, '--url', url);
  assert.equal(result.status, 0, result.stderr);
  const saved = readFileSync(file, 'utf8');
  const [originalEvent, added] = JSON.parse(saved);
  assert.deepEqual(originalEvent, event);
  assert.match(added.id, /^[a-f0-9-]{36}$/);
  assert.notEqual(added.id, event.id);
  assert.equal(saved, formatEvents([event, { ...event, id: added.id, place: 'lab', url }]));
});
