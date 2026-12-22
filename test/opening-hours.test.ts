import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateInIst, formatWeeklyHours, getOpeningStatus, parseOpeningHours } from '../src/opening-hours.ts';
import { validatePlaces } from '../src/places.ts';

function atIst(year: number, month: number, day: number, hour: number, minute: number): Date {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute) - 330 * 60_000;
  return new Date(utcMs);
}

const monday = atIst(2026, 12, 14, 10, 0);

function closure(start: string, end: string) {
  return { start: `${start}+05:30`, end: `${end}+05:30` };
}

test('shows the interruption alongside regular hours for the whole IST date', () => {
  const schedule = parseOpeningHours('Mo-Fr 10:00-16:00')!;
  const closures = [closure('2026-12-14T12:00', '2026-12-14T14:00')];
  const week = formatWeeklyHours(schedule, monday, [], closures);
  assert.deepEqual(week[0], { day: 'Monday', hours: '10 am–4 pm', closureHours: '12 pm–2 pm' });
  assert.deepEqual(formatWeeklyHours(schedule, atIst(2026, 12, 14, 15, 0), [], closures), week);
  assert.deepEqual(week[1], { day: 'Tuesday', hours: '10 am–4 pm' });
});

test('shows Closed when separate closures cover every opening, including split shifts', () => {
  const schedule = parseOpeningHours('Mo 10:00-12:00,13:00-16:00')!;
  const closures = [
    closure('2026-12-14T09:00', '2026-12-14T12:00'),
    closure('2026-12-14T13:00', '2026-12-14T17:00'),
  ];
  assert.deepEqual(formatWeeklyHours(schedule, monday, [], closures)[0], { day: 'Monday', hours: 'Closed' });
});

test('clips an overnight closure to both IST dates and merges unsorted overlaps', () => {
  const schedule = parseOpeningHours('Mo 21:00-04:00')!;
  const closures = [
    closure('2026-12-15T00:15', '2026-12-15T03:00'),
    closure('2026-12-14T23:00', '2026-12-15T01:30'),
    closure('2026-12-15T04:00', '2026-12-15T05:00'),
  ];
  const week = formatWeeklyHours(schedule, monday, [], closures);
  assert.deepEqual(week.slice(0, 2), [
    { day: 'Monday', hours: '9 pm–midnight', closureHours: '11 pm–midnight' },
    { day: 'Tuesday', hours: 'Midnight–4 am', closureHours: 'Midnight–3 am' },
  ]);
  assert.deepEqual(formatWeeklyHours(schedule, atIst(2026, 12, 15, 0, 0), [], closures)[0], week[1]);
});

test('applies closures after holiday rules and preserves holiday uncertainty on partial days', () => {
  const holidays = [{ date: '2026-12-14', name: 'Campus holiday' }];
  const closures = [closure('2026-12-14T10:00', '2026-12-14T12:00')];
  const schedule = parseOpeningHours('Mo 10:00-16:00')!;
  assert.deepEqual(formatWeeklyHours(schedule, monday, holidays, closures)[0], {
    day: 'Monday', hours: '10 am–4 pm', closureHours: '10 am–12 pm', note: 'May differ · Campus holiday',
  });
  const holidayOff = parseOpeningHours('Mo 10:00-16:00; PH off')!;
  assert.deepEqual(formatWeeklyHours(holidayOff, monday, holidays, closures)[0], { day: 'Monday', hours: 'Closed' });
});

test('keeps closure-free weeks unchanged, including uninterrupted 24-hour schedules', () => {
  const schedule = parseOpeningHours('Mo-Fr 10:00-16:00')!;
  const earlier = [closure('2026-12-01T10:00', '2026-12-01T12:00')];
  assert.deepEqual(formatWeeklyHours(schedule, monday, [], earlier), formatWeeklyHours(schedule, monday));
  const continuous = parseOpeningHours('24/7')!;
  assert.deepEqual(formatWeeklyHours(continuous, monday, [], earlier), []);
  const closures = [closure('2026-12-14T12:00', '2026-12-14T14:00')];
  assert.deepEqual(formatWeeklyHours(continuous, monday, [], closures)[0], {
    day: 'Monday', hours: 'Open 24 hours', closureHours: '12 pm–2 pm',
  });
});

test('shows the Post Office week from Monday to Sunday, including the shorter Saturday', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00; Sa 09:00-14:00');
  assert.ok(schedule);
  const week = formatWeeklyHours(schedule, monday);
  assert.equal(week.length, 7);
  assert.deepEqual(week[0], { day: 'Monday', hours: '9 am–5 pm' });
  assert.deepEqual(week[5], { day: 'Saturday', hours: '9 am–2 pm' });
  assert.deepEqual(week[6], { day: 'Sunday', hours: 'Closed' });
});

test('keeps a lunch break but combines touching and overlapping shifts', () => {
  const schedule = parseOpeningHours('Mo 09:00-12:00,11:30-13:00,14:30-16:00,16:00-17:00');
  assert.ok(schedule);
  assert.equal(formatWeeklyHours(schedule, monday)[0]?.hours, '9 am–1 pm, 2:30 pm–5 pm');
});

test('shows both parts of an overnight shift across the week boundary', () => {
  const schedule = parseOpeningHours('Su 22:00-02:00; Mo 01:00-03:00');
  assert.ok(schedule);
  const week = formatWeeklyHours(schedule, monday);
  assert.equal(week[6]?.hours, '10 pm–midnight');
  assert.equal(week[0]?.hours, 'Midnight–3 am');
  assert.equal(schedule[1]?.shifts[0]?.openMinute, 60);
});

test('keeps a full day distinct from a full week and handles a midnight close', () => {
  const schedule = parseOpeningHours('Mo 00:00-24:00; Tu 08:30-00:00');
  assert.ok(schedule);
  const week = formatWeeklyHours(schedule, monday);
  assert.equal(week[0]?.hours, 'Open 24 hours');
  assert.equal(week[1]?.hours, '8:30 am–midnight');
  assert.equal(week[2]?.hours, 'Closed');
  for (const raw of ['24/7', 'Mo-Su 00:00-12:00,12:00-24:00']) {
    const fullWeek = parseOpeningHours(raw);
    assert.ok(fullWeek);
    assert.deepEqual(formatWeeklyHours(fullWeek, monday), []);
  }
});

test('starts the list on the new day at midnight in India', () => {
  const schedule = parseOpeningHours('Mo 09:00-12:00')!;
  const before = new Date('2026-12-20T18:29:59Z');
  const after = new Date('2026-12-20T18:30:00Z');
  assert.equal(dateInIst(before), '2026-12-20');
  assert.equal(dateInIst(after), '2026-12-21');
  assert.deepEqual(formatWeeklyHours(schedule, before)[0], { day: 'Sunday', hours: 'Closed' });
  assert.deepEqual(formatWeeklyHours(schedule, after)[0], { day: 'Monday', hours: '9 am–12 pm' });
});

test('SBI closes on second and fourth Saturdays and public holidays', () => {
  const schedule = parseOpeningHours('Mo-Sa 10:00-16:00; Sa[2,4] off; PH off')!;
  const holidays = [{ date: '2027-01-26', name: 'Republic Day' }];
  for (const day of [2, 9, 16, 23, 30]) {
    const week = formatWeeklyHours(schedule, atIst(2027, 1, day - 1, 11, 0), holidays);
    const hours = day === 9 || day === 23 ? 'Closed' : '10 am–4 pm';
    assert.deepEqual(week[1], { day: 'Saturday', hours });
    assert.deepEqual(week[2], { day: 'Sunday', hours: 'Closed' });
    if (day === 23) {
      assert.deepEqual(week[4], { day: 'Tuesday', hours: 'Closed' });
      assert.deepEqual(week[5], { day: 'Wednesday', hours: '10 am–4 pm' });
    }
  }
});

test('carries a real overnight shift into a holiday but not out of it', () => {
  const schedule = parseOpeningHours('Mo-Su 22:00-02:00; PH off')!;
  const holidays = [{ date: '2026-12-25', name: 'Christmas Day' }];
  const week = formatWeeklyHours(schedule, atIst(2026, 12, 25, 1, 0), holidays);
  assert.deepEqual(week[0], { day: 'Friday', hours: 'Midnight–2 am' });
  assert.deepEqual(week[1], { day: 'Saturday', hours: '10 pm–midnight' });
});

test('parses standard weekday and Saturday schedules', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00; Sa 09:00-14:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 19, 15, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 9 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 12, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 9 am',
  });
});

test('shows the same closing time on both sides of a shift change', () => {
  const schedule = parseOpeningHours('Mo 09:00-12:00,12:00-17:00');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 5 pm' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 11, 59)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 12, 0)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens next Monday at 9 am',
  });
});

test('follows overlapping shifts without shortening the period or skipping a break', () => {
  const schedule = parseOpeningHours('Mo 09:00-13:00,10:00-11:00,12:00-17:00,17:01-18:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 30)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens at 5:01 pm',
  });
});

test('joins Sunday and Monday shifts at midnight', () => {
  const schedule = parseOpeningHours('Su 18:00-24:00; Mo 00:00-03:00');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 3 am' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 23, 59)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 0, 0)), expected);
});

test('extends an overnight shift into the next day across the Saturday to Sunday rollover', () => {
  const schedule = parseOpeningHours('Sa 22:00-02:00; Su 01:00-04:00,04:00-06:30');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 6:30 am' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 19, 23, 0)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 0, 30)), expected);
});

test('names the closing day when more than 24 hours remain', () => {
  const schedule = parseOpeningHours('Mo-Fr 00:00-24:00; Sa 00:00-14:00');
  assert.ok(schedule);

  const statusAt = (day: number, hour: number, minute: number) =>
    getOpeningStatus(schedule, atIst(2026, 12, day, hour, minute)).text;
  assert.equal(statusAt(14, 10, 0), 'Open · closes Saturday at 2 pm');
  assert.equal(statusAt(18, 13, 59), 'Open · closes Saturday at 2 pm');
  // Friday 2 pm has already passed when it closes, so it still names Saturday.
  assert.equal(statusAt(18, 14, 0), 'Open · closes Saturday at 2 pm');
  assert.equal(statusAt(18, 14, 1), 'Open · closes Saturday at 2 pm');
  assert.equal(statusAt(19, 10, 0), 'Open · closes at 2 pm');
});

test('names the closing day when it closes tomorrow less than 24 hours from now (#125)', () => {
  const schedule = parseOpeningHours('Mo 08:00-24:00; Tu 00:00-09:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 10, 0)), {
    isOpen: true,
    text: 'Open · closes Tuesday at 9 am',
  });
  // On Tuesday morning it closes today.
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 22, 1, 0)), {
    isOpen: true,
    text: 'Open · closes at 9 am',
  });
});

test('says next week when it opens on the same weekday a week later (#125)', () => {
  const schedule = parseOpeningHours('Mo 08:00-09:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 10, 0)), {
    isOpen: false,
    text: 'Closed · opens next Monday at 8 am',
  });
  // Before it opens on Monday, it opens today.
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 7, 0)), {
    isOpen: false,
    text: 'Closed · opens at 8 am',
  });
  // On Sunday, Monday is tomorrow, not next week.
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 20, 10, 0)), {
    isOpen: false,
    text: 'Closed · opens Monday at 8 am',
  });
});

test('keeps a night shift that closes after midnight without a day (#125)', () => {
  const schedule = parseOpeningHours('Mo 20:00-02:00');
  assert.ok(schedule);

  const expected = { isOpen: true, text: 'Open · closes at 2 am' };
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 21, 21, 0)), expected);
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 22, 1, 0)), expected);
});

test('uses Sunday for a multi-day shift ending at Saturday midnight', () => {
  const schedule = parseOpeningHours('Mo-Sa 00:00-24:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
    isOpen: true,
    text: 'Open · closes Sunday at 12 am',
  });
});

test('recognises continuous weekly coverage even when each day has multiple shifts', () => {
  for (const hours of ['24/7', 'Mo-Su 00:00-12:00,12:00-24:00']) {
    const schedule = parseOpeningHours(hours);
    assert.ok(schedule);
    assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 14, 10, 0)), {
      isOpen: true,
      text: 'Open 24 hours',
    });
  }
});

test('handles afternoon breaks on the same day', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-13:00, 14:30-17:30');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 13, 45)), {
    isOpen: false,
    text: 'Closed · opens at 2:30 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 15, 0)), {
    isOpen: true,
    text: 'Open · closes at 5:30 pm',
  });
});

test('handles overnight shifts past midnight', () => {
  const schedule = parseOpeningHours('Mo-Su 14:00-02:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 15, 1, 0)), {
    isOpen: true,
    text: 'Open · closes at 2 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 15, 3, 0)), {
    isOpen: false,
    text: 'Closed · opens at 2 pm',
  });
});

test('always uses Indian Standard Time regardless of device timezone', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  const savedTimezone = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const utcTime = new Date('2026-12-16T04:30:00Z');
    assert.deepEqual(getOpeningStatus(schedule, utcTime), {
      isOpen: true,
      text: 'Open · closes at 5 pm',
    });
  } finally {
    if (savedTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = savedTimezone;
    }
  }
});

test('rejects free-text and invalid opening_hours strings in validatePlaces', () => {
  assert.equal(parseOpeningHours('9 A.M. to 5 P.M on weekdays'), null);
  assert.equal(parseOpeningHours('Mo-Fr 25:00-17:00'), null);
  assert.equal(parseOpeningHours(''), null);

  const errors = validatePlaces({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          id: 'post-office',
          name: 'Post Office',
          category: 'services',
          opening_hours: '9 A.M. to 5 P.M on weekdays',
        },
        geometry: { type: 'Point', coordinates: [77.894051, 29.863784] },
      },
    ],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"post-office"/);
  assert.match(errors[0]!, /"opening_hours"/);
});
test('treats opening minute as open and closing minute as closed', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 9, 0)), {
    isOpen: true,
    text: 'Open · closes at 5 pm',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 17, 0)), {
    isOpen: false,
    text: 'Closed · opens Thursday at 9 am',
  });
});

test('handles 24:00 closing time at midnight boundary', () => {
  const schedule = parseOpeningHours('Mo-Su 08:30-24:00');
  assert.ok(schedule);

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 16, 23, 59)), {
    isOpen: true,
    text: 'Open · closes at 12 am',
  });

  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 17, 0, 0)), {
    isOpen: false,
    text: 'Closed · opens at 8:30 am',
  });
});

test('supports wrap-around day ranges and comma-separated days', () => {
  const weekendWrap = parseOpeningHours('Sa-Mo 10:00-18:00');
  assert.ok(weekendWrap);

  // Monday 11:00 IST -> Open
  assert.equal(getOpeningStatus(weekendWrap, atIst(2026, 12, 14, 11, 0)).isOpen, true);
  // Tuesday 11:00 IST -> Closed until Saturday
  assert.deepEqual(getOpeningStatus(weekendWrap, atIst(2026, 12, 15, 11, 0)), {
    isOpen: false,
    text: 'Closed · opens Saturday at 10 am',
  });

  const alternateDays = parseOpeningHours('Mo,We,Fr 14:00-18:00');
  assert.ok(alternateDays);
  // Tuesday 15:00 IST -> Closed until Wednesday
  assert.deepEqual(getOpeningStatus(alternateDays, atIst(2026, 12, 15, 15, 0)), {
    isOpen: false,
    text: 'Closed · opens Wednesday at 2 pm',
  });
});

test('handles IST day rollover when browser timezone is still on the previous day', () => {
  const schedule = parseOpeningHours('Mo-Fr 09:00-17:00');
  assert.ok(schedule);

  const savedTimezone = process.env.TZ;
  try {
    // Sunday Dec 20, 2026 at 19:00 UTC = Monday Dec 21 at 00:30 IST (still Sunday 11:00 AM in LA)
    process.env.TZ = 'America/Los_Angeles';
    const sundayEveningUtc = new Date('2026-12-20T19:00:00Z');
    assert.deepEqual(getOpeningStatus(schedule, sundayEveningUtc), {
      isOpen: false,
      text: 'Closed · opens at 9 am',
    });
  } finally {
    if (savedTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = savedTimezone;
    }
  }
  test('later rules replace earlier rules for the same day', () => {
  const schedule = parseOpeningHours('Mo-Su 09:00-17:00; Sa 09:00-14:00');
  assert.ok(schedule);

  // Saturday 26 Dec 2026 at 15:00 IST (09:30 UTC) is closed after 14:00
  const saturdayAfternoon = new Date('2026-12-26T09:30:00Z');
  assert.deepEqual(getOpeningStatus(schedule, saturdayAfternoon), {
    isOpen: false,
    text: 'Closed · opens Sunday at 9 am',
  });

  // Saturday 26 Dec 2026 at 13:00 IST (07:30 UTC) is open until 2 pm
  const saturdayMidday = new Date('2026-12-26T07:30:00Z');
  assert.deepEqual(getOpeningStatus(schedule, saturdayMidday), {
    isOpen: true,
    text: 'Open · closes at 2 pm',
  });
});
});

test('a fifth Thursday shift stays open even when the next one is 119 days away', () => {
  const schedule = parseOpeningHours('Th[5] 09:00-12:00')!;
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 31, 10, 0)), {
    isOpen: true,
    text: 'Open · closes at 12 pm',
  });
});

test('at closing time the next fifth Thursday is shown across the year boundary', () => {
  const schedule = parseOpeningHours('Th[5] 09:00-12:00')!;
  assert.deepEqual(getOpeningStatus(schedule, atIst(2026, 12, 31, 12, 0)), {
    isOpen: false,
    text: 'Closed · opens 29 Apr at 9 am',
  });
});
