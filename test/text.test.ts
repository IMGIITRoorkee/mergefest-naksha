import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { textRows } from '../scripts/text-table.ts';
import { closedNote, type Closure } from '../src/closures.ts';
import { formatEventTime } from '../src/events.ts';
import { openNowNoteText } from '../src/open-now.ts';
import { formatWeeklyHours, getOpeningStatus, parseOpeningHours } from '../src/opening-hours.ts';
import { searchNoteText } from '../src/search-results.ts';
import { en } from '../src/text-en.ts';
import { hi } from '../src/text-hi.ts';
import { langOf } from '../src/text.ts';

const at = (time: string) => new Date(`2026-12-${time}:00+05:30`);
const status = (hours: string, time: string, holidays: { date: string; name: string }[] = []) =>
  getOpeningStatus(parseOpeningHours(hours)!, at(time), holidays, false, hi).text;

test('every line has Hindi, and names and numbers survive in it', () => {
  for (const { key, en: english, hi: hindi } of textRows()) {
    // The language button is in the other language on purpose.
    if (key === 'otherLanguage' || key === 'switchLanguage') continue;
    // This one names the button to press again, which is in Hindi.
    if (key !== 'hindiFailed') assert.equal(langOf(english), 'en', key);
    assert.equal(langOf(hindi), 'hi', `${key}: ${hindi}`);
    assert.doesNotMatch(hindi, /undefined|NaN|\[object/, key);
    for (const name of ['Diwali', 'Nesci', 'hostel', 'A. Student', '29.866000, 77.896000']) {
      assert.equal(hindi.includes(name), english.includes(name), `${key}: ${name}`);
    }
  }
});

test('the pages have the English line for each key they name', () => {
  for (const file of ['index.html', 'cards.html']) {
    const tags = [...readFileSync(file, 'utf8').matchAll(/<[a-z][^>]*\bdata-(?:text|label|placeholder)="[^>]*>([^<]*)/g)];
    assert.ok(tags.length > 10, file);
    for (const [tag, words] of tags) {
      const attribute = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag!)?.[1];
      const shown = { 'data-text': words, 'data-label': attribute('aria-label'), 'data-placeholder': attribute('placeholder') };
      for (const [name, english] of Object.entries(shown)) {
        const key = attribute(name);
        if (key) assert.equal(english!.trim().replaceAll('&amp;', '&'), en[key as 'more'], `${file}: ${key}`);
      }
    }
  }
});

test('opening hours read naturally in Hindi', () => {
  // 21 December 2026 is a Monday.
  assert.equal(status('Mo-Fr 09:00-17:30', '21T10:00'), 'खुला है · शाम 5:30 बजे बंद होगा');
  assert.equal(status('Mo-Fr 09:00-17:30', '21T08:00'), 'बंद है · सुबह 9 बजे खुलेगा');
  assert.equal(status('Mo-Fr 09:00-17:30', '25T18:00'), 'बंद है · सोमवार सुबह 9 बजे खुलेगा');
  assert.equal(status('Mo 09:00-17:30', '21T18:00'), 'बंद है · अगले सोमवार सुबह 9 बजे खुलेगा');
  assert.equal(status('Mo-Su 18:00-02:00', '21T23:00'), 'खुला है · रात 2 बजे बंद होगा');
  assert.equal(status('Mo-Su 00:00-24:00', '21T23:00'), '24 घंटे खुला');
  assert.equal(
    status('Mo-Fr 09:00-17:30', '25T10:00', [{ date: '2026-12-25', name: 'Christmas' }]),
    'आम तौर पर शाम 5:30 बजे तक खुला · आज समय अलग हो सकता है (Christmas)',
  );
});

test('the week keeps the same days and shape in both languages', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-13:00,14:00-17:30; Sa 18:00-24:00')!;
  const closures = [{ start: '2026-12-22T09:00+05:30', end: '2026-12-22T11:00+05:30' }];
  const holidays = [{ date: '2026-12-25', name: 'Christmas' }];
  const week = formatWeeklyHours(schedule, at('21T10:00'), holidays, closures, hi);
  assert.deepEqual(week.map((row) => row.day), ['सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार', 'रविवार']);
  assert.equal(week[0]!.hours, 'सुबह 9 से दोपहर 1 बजे, दोपहर 2 से शाम 5:30 बजे');
  assert.equal(week[1]!.closureHours, 'सुबह 9 से सुबह 11 बजे');
  assert.equal(week[4]!.note, 'समय अलग हो सकता है · Christmas');
  assert.equal(week[5]!.hours, 'शाम 6 से रात 12 बजे');
  assert.equal(week[6]!.hours, 'बंद');
  const english = formatWeeklyHours(schedule, at('21T10:00'), holidays, closures);
  assert.deepEqual(week.map((row) => Object.keys(row)), english.map((row) => Object.keys(row)));
  // A place that never closes has no table in either language.
  assert.deepEqual(formatWeeklyHours(parseOpeningHours('Mo-Su 00:00-24:00')!, at('21T10:00'), [], [], hi), []);
});

test('Hindi dates and times are the time in Roorkee', () => {
  // 20:00 UTC on the 21st is already 1:30 am on the 22nd in Roorkee.
  assert.equal(hi.time(Date.parse('2026-12-21T20:00Z')), 'रात 1:30 बजे');
  assert.match(hi.date(Date.parse('2026-12-21T20:00Z')), /^मंगल.*22 दिसंबर$/);
  const event = { start: '2026-12-21T18:00+05:30', end: '2026-12-21T20:00+05:30' };
  assert.equal(formatEventTime(event, false, hi), 'शाम 6 बजे – रात 8 बजे');
  const closure = { ...event, title: 'Repairs', reason: 'Repairs', place: 'sbi' } satisfies Closure;
  assert.equal(closedNote(closure, at('21T19:00').getTime(), hi), 'रात 8 बजे तक बंद');
  assert.equal(closedNote(closure, at('21T10:00').getTime(), hi), 'शाम 6 बजे से बंद');
});

test('notes are in Hindi too', () => {
  assert.equal(searchNoteText(' hostel ', 6, 4, hi), '6 में से 4 दिख रहे हैं, 2 आपके फ़िल्टर से छिपे हैं');
  assert.equal(searchNoteText(' hostel ', 6, 6, hi), '"hostel" के लिए 6 स्थान दिख रहे हैं');
  assert.match(openNowNoteText(at('25T10:00'), [{ date: '2026-12-25', name: 'Christmas' }], false, hi), /अभी खुले हैं।.*आज \(Christmas\)/);
});

test('langOf goes by the letters, so an English name on a Hindi page is marked English', () => {
  assert.equal(langOf('Cafe Coffee Day'), 'en');
  assert.equal(langOf('शताब्दी द्वार'), 'hi');
  assert.equal(langOf('Nesci को तारांकित करें'), 'hi');
});
