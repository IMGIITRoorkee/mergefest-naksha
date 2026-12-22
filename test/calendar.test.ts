import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventCalendar } from '../src/calendar.ts';

const event = {
  id: 'open-mic',
  title: 'Music, art; Q&A\r\nRoom\\1',
  place: 'hall',
  start: '2026-12-19T23:30:00+05:30',
  end: '2026-12-20T01:30:00+05:30',
};
const link = 'https://example.org/map/#hall';
const now = new Date('2026-12-01T00:00:00Z');

test('exports both instants over midnight and escapes calendar text', () => {
  const lines = eventCalendar(event, 'Hall, A; B', link, now).split('\r\n');
  assert.ok(lines.includes('DTSTAMP:20261201T000000Z'));
  assert.ok(lines.includes('DTSTART:20261219T180000Z'));
  assert.ok(lines.includes('DTEND:20261219T200000Z'));
  assert.ok(lines.includes('SUMMARY:Music\\, art\\; Q&A\\nRoom\\\\1'));
  assert.ok(lines.includes('LOCATION:Hall\\, A\\; B'));
  assert.ok(lines.includes('DESCRIPTION:' + link));
  assert.ok(lines.includes('URL:' + link));
  assert.deepEqual(lines.slice(-3), ['END:VEVENT', 'END:VCALENDAR', '']);
});

test('preserves multi-day dates and both links, with a stable UID across exports', () => {
  const url = 'https://example.org/fest';
  const fest = { ...event, url, end: '2026-12-22T09:00:00+05:30' };
  const exportAt = (date: Date) => eventCalendar(fest, 'Hall', link, date).replace(/\r\n /g, '');
  const file = exportAt(now);
  assert.ok(file.includes('DTEND:20261222T033000Z'));
  assert.ok(file.includes('URL:' + url));
  assert.ok(file.includes('DESCRIPTION:' + url + '\\n' + link));
  const uid = file.match(/^UID:.+/m)?.[0];
  assert.ok(uid);
  assert.ok(exportAt(new Date(0)).includes(uid));
});

test('uses distinct UIDs for distinct IDs even when event details match', () => {
  const uid = (id: string) => eventCalendar({ ...event, id }, 'Hall', link, now)
    .replace(/\r\n /g, '').split('\r\n').find((line) => line.startsWith('UID:'));

  assert.equal(uid('open-mic'), 'UID:open-mic@naksha.iitr');
  assert.equal(uid('second-open-mic'), 'UID:second-open-mic@naksha.iitr');
});

test('folds long UTF-8 lines without splitting characters', () => {
  const title = 'संगीत 🎵'.repeat(30);
  const file = eventCalendar({ ...event, title }, 'Hall', link, now);
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(file.replace(/\r\n /g, '').includes('SUMMARY:' + title));
});
