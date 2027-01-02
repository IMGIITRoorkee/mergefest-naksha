import type { Closure } from './closures.ts';
import type { Holiday } from './holidays.ts';
import { en, type Text } from './text-en.ts';

const SHORT_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

type DayNumber = 0 | 1 | 2 | 3 | 4 | 5 | 6;

interface Shift {
  openMinute: number; // minutes from midnight (0..1439)
  closeMinute: number; // minutes from midnight (1..1440); if <= openMinute, closes the next day
}

interface Rule {
  days: DayNumber[];
  weeks: number[] | null; // which of that weekday in the month, -1 being the last; null is every week
  holidays: boolean; // also applies on public holidays ("PH")
  shifts: Shift[]; // empty when the rule says "off"
}

/** The rules in the order written. For any date, the last rule that matches it wins. */
export type Schedule = Rule[];

const ALL_DAYS: DayNumber[] = [0, 1, 2, 3, 4, 5, 6];
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

const TIME_RANGE_PATTERN = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/;
const DAY_PART_PATTERN = /^(Su|Mo|Tu|We|Th|Fr|Sa)(?:-(Su|Mo|Tu|We|Th|Fr|Sa))?$/;
// One weekday followed by the weeks it applies to, such as Sa[2,4] or Su[-1].
const WEEK_PART_PATTERN = /^(Su|Mo|Tu|We|Th|Fr|Sa)\[(-?[1-5](?:,-?[1-5])*)\]$/;

function toMinutes(hoursText: string, minutesText: string, allowMidnightEnd = false): number | null {
  const hours = Number(hoursText);
  const minutes = Number(minutesText);

  if (minutes < 0 || minutes > 59) return null;
  if (allowMidnightEnd && hours === 24 && minutes === 0) return 1440;
  if (hours < 0 || hours > 23) return null;

  return hours * 60 + minutes;
}

function parseDays(dayGroup: string): DayNumber[] | null {
  const days = new Set<DayNumber>();

  for (const part of dayGroup.split(',')) {
    const match = DAY_PART_PATTERN.exec(part.trim());
    if (!match) return null;

    const firstDay = SHORT_DAYS.indexOf(match[1] as (typeof SHORT_DAYS)[number]) as DayNumber;

    if (!match[2]) {
      days.add(firstDay);
    } else {
      const lastDay = SHORT_DAYS.indexOf(match[2] as (typeof SHORT_DAYS)[number]) as DayNumber;
      let day = firstDay;

      while (true) {
        days.add(day);
        if (day === lastDay) break;
        day = ((day + 1) % 7) as DayNumber;
      }
    }
  }

  return Array.from(days);
}

function parseShifts(timeText: string): Shift[] | null {
  if (timeText === 'off') return [];

  const shifts: Shift[] = [];

  for (const rangeText of timeText.split(',')) {
    const match = TIME_RANGE_PATTERN.exec(rangeText.trim());
    if (!match) return null;

    const openMinute = toMinutes(match[1]!, match[2]!, false);
    const closeMinute = toMinutes(match[3]!, match[4]!, true);

    if (openMinute === null || closeMinute === null) return null;

    shifts.push({ openMinute, closeMinute });
  }

  return shifts.sort((a, b) => a.openMinute - b.openMinute);
}

function parseRule(rule: string): Rule | null {
  if (rule === '24/7') {
    return {
      days: ALL_DAYS,
      weeks: null,
      holidays: false,
      shifts: [{ openMinute: 0, closeMinute: 1440 }],
    };
  }

  const spaceIndex = rule.search(/\s+/);
  if (spaceIndex === -1) return null;

  const dayText = rule.slice(0, spaceIndex);
  const shifts = parseShifts(rule.slice(spaceIndex + 1).trim());

  if (!shifts) return null;

  const weekly = WEEK_PART_PATTERN.exec(dayText);

  if (weekly) {
    const day = SHORT_DAYS.indexOf(weekly[1] as (typeof SHORT_DAYS)[number]) as DayNumber;

    return {
      days: [day],
      weeks: weekly[2]!.split(',').map(Number),
      holidays: false,
      shifts,
    };
  }

  // PH can stand alone or in a list with weekdays, such as Su,PH.
  const parts = dayText.split(',');
  const weekdays = parts.filter((part) => part !== 'PH');
  const days = weekdays.length > 0 ? parseDays(weekdays.join(',')) : [];

  return days
    ? {
        days,
        weeks: null,
        holidays: weekdays.length < parts.length,
        shifts,
      }
    : null;
}

/**
 * Parses an OpenStreetMap opening_hours string into a list of rules.
 * Returns null if the format is invalid.
 */
export function parseOpeningHours(raw: string): Schedule | null {
  const text = raw.trim();
  if (!text) return null;

  const rules: Rule[] = [];

  for (const part of text.split(';')) {
    if (!part.trim()) continue;

    const rule = parseRule(part.trim());
    if (!rule) return null;

    rules.push(rule);
  }

  return rules.length > 0 ? rules : null;
}

/** The shifts that start on a date. The date's UTC fields hold the day in India. */
function shiftsOn(schedule: Schedule, date: Date, isHoliday: boolean): Shift[] {
  const day = date.getUTCDay() as DayNumber;
  const dayOfMonth = date.getUTCDate();

  const daysInMonth = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();

  const week = Math.ceil(dayOfMonth / 7);
  const weekFromEnd = -(Math.floor((daysInMonth - dayOfMonth) / 7) + 1);

  const rule = schedule.findLast(
    (r) =>
      (r.holidays && isHoliday) ||
      (r.days.includes(day) &&
        (r.weeks === null ||
          r.weeks.includes(week) ||
          r.weeks.includes(weekFromEnd))),
  );

  return rule?.shifts ?? [];
}

function inIst(now: Date): Date {
  return new Date(now.getTime() + IST_OFFSET_MS);
}

export function dateInIst(now: Date): string {
  return inIst(now).toISOString().slice(0, 10);
}

function dayAt(schedule: Schedule, istTime: Date, offset: number, holidays: Holiday[]) {
  const date = new Date(istTime.getTime() + offset * DAY_MS);
  const key = date.toISOString().slice(0, 10);
  const holiday = holidays.find((h) => h.date === key)?.name;
  return {
    date,
    holiday,
    // Set when the hours don't say what happens on a holiday, so the usual ones may not apply.
    unsureHoliday: schedule.some((rule) => rule.holidays) ? undefined : holiday,
    shifts: shiftsOn(schedule, date, holiday !== undefined),
  };
}

function mayDiffer(holiday: string, isToday: boolean, text: Text): string {
  return ` · ${isToday ? text.hoursMayDifferToday(holiday) : text.hoursMayDiffer(holiday)}`;
}

/** When a shift first has the place open, in minutes, or undefined if closures cover all of it. They must be merged. */
function firstOpenMinute(shift: Shift, closures: readonly Shift[]): number | undefined {
  const closure = closures.find((range) => range.openMinute <= shift.openMinute && shift.openMinute < range.closeMinute);
  const minute = closure ? closure.closeMinute : shift.openMinute;
  return minute < shift.closeMinute ? minute : undefined;
}

function mergeRanges(ranges: Shift[]): Shift[] {
  const merged: Shift[] = [];
  for (const range of ranges.sort((a, b) => a.openMinute - b.openMinute)) {
    const last = merged.at(-1);
    if (last && range.openMinute <= last.closeMinute) {
      last.closeMinute = Math.max(last.closeMinute, range.closeMinute);
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/** The next seven dates in India, with any temporary closures for this place. */
export function formatWeeklyHours(
  schedule: Schedule,
  now: Date,
  holidays: Holiday[] = [],
  closures: readonly Pick<Closure, 'start' | 'end'>[] = [],
  text: Text = en,
) {
  const istTime = inIst(now);
  const closureTimes = closures.map(({ start, end }) => ({ start: Date.parse(start), end: Date.parse(end) }));
  let previous = dayAt(schedule, istTime, -1, holidays).shifts;
  const week = Array.from({ length: 7 }, (_, offset) => {
    const { date, unsureHoliday, shifts: today } = dayAt(schedule, istTime, offset, holidays);
    const ranges: Shift[] = [];

    // Split overnight shifts at midnight so the following morning isn't marked closed.
    for (const { openMinute, closeMinute } of previous) {
      if (closeMinute <= openMinute && closeMinute > 0) {
        ranges.push({ openMinute: 0, closeMinute });
      }
    }
    for (const { openMinute, closeMinute } of today) {
      ranges.push({ openMinute, closeMinute: closeMinute <= openMinute ? 1440 : closeMinute });
    }

    previous = today;

    const shifts = mergeRanges(ranges);
    const midnight = Math.floor(date.getTime() / DAY_MS) * DAY_MS - IST_OFFSET_MS;
    const closureRanges: Shift[] = [];
    for (const { start, end } of closureTimes) {
      const openMinute = Math.max(0, (start - midnight) / 60_000);
      const closeMinute = Math.min(1440, (end - midnight) / 60_000);
      if (openMinute < closeMinute) closureRanges.push({ openMinute, closeMinute });
    }
    const interruptions = mergeRanges(closureRanges).filter((closure) => shifts.some((shift) =>
      shift.openMinute < closure.closeMinute && closure.openMinute < shift.closeMinute,
    ));
    const closed = interruptions.length > 0 && shifts.every((shift) => interruptions.some((closure) =>
      closure.openMinute <= shift.openMinute && shift.closeMinute <= closure.closeMinute,
    ));
    const hours = closed ? [] : shifts.map((shift) =>
      shift.openMinute === 0 && shift.closeMinute === 1440 ? text.open24 : text.hours(shift.openMinute, shift.closeMinute),
    );
    return {
      day: text.weekday(date.getUTCDay()),
      hours: hours.join(', ') || text.closed,
      ...(!closed && interruptions.length > 0 ? { closureHours: interruptions.map((shift) => text.hours(shift.openMinute, shift.closeMinute)).join(', ') } : {}),
      // A day that is usually closed stays closed on a holiday.
      ...(!closed && unsureHoliday !== undefined && today.length > 0 ? { note: text.mayDiffer(unsureHoliday) } : {}),
    };
  });
  return week.every((row) => row.hours === text.open24 && !row.closureHours) ? [] : week;
}

export interface OpeningStatus {
  /** False when it would usually be open but today's hours aren't known. */
  isOpen: boolean;
  /** Usually open now, but it's a holiday and the hours don't mention holidays. */
  isUnsure?: true;
  text: string;
}

/**
 * Checks whether a place is open at `now`, always using Indian Standard Time (UTC+5:30).
 * The next opening time skips `closures`. One that is on at `now` is for placeStatus to say.
 */
export function getOpeningStatus(
  schedule: Schedule,
  now: Date = new Date(),
  holidays: Holiday[] = [],
  isCustomTime = false,
  text: Text = en,
  closures: readonly Pick<Closure, 'start' | 'end'>[] = [],
): OpeningStatus {
  const istTime = inIst(now);
  const today = Math.floor(istTime.getTime() / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  // In minutes from today's midnight, like the shifts below.
  const closureRanges = mergeRanges(closures.map(({ start, end }) => ({
    openMinute: Math.floor((Date.parse(start) - today) / 60_000),
    closeMinute: Math.ceil((Date.parse(end) - today) / 60_000),
  })));
  const currentMinute = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();
  let openUntil = currentMinute;
  // When the shift that is open right now started.
  let openSince = currentMinute;
  // Whether a shift that is open right now began on a day whose hours we know.
  let isSure = false;
  let openShiftHoliday: { name: string; isToday: boolean } | undefined;

  function currentShiftStatus(): OpeningStatus {
    const daysAhead = Math.floor(openUntil / 1440);
    const closingDay = (istTime.getUTCDay() + daysAhead + 7) % 7;

    // No day if it closes today (midnight tonight counts as today), or if
    // it has been open less than a day in all, like a night shift that
    // closes at 2 am. Otherwise "closes at 9 am" could read as a time
    // that has already passed today.
    const closesToday = Math.floor((openUntil - 1) / 1440) === 0;
    const when =
      closesToday || openUntil - openSince < 1440
        ? ''
        : text.weekday(closingDay, daysAhead === 7);

    if (!isSure && openShiftHoliday) {
      const { name, isToday } = openShiftHoliday;
      return {
        isOpen: false,
        isUnsure: true,
        text: text.usuallyOpenUntil(text.clock(openUntil), when) + mayDiffer(name, isToday, text),
      };
    }

    return {
      isOpen: true,
      text: text.openUntil(text.clock(openUntil), when),
    };
  }

  // Count from yesterday's midnight, including overnight shifts.
  // Fifth weekdays can be 119 days apart. Allow a year for holiday exceptions,
  // but keep the search bounded for schedules that never open.
  for (let offset = -1; offset <= 366; offset++) {
    const { holiday, unsureHoliday, shifts } = dayAt(schedule, istTime, offset, holidays);
    const midnight = offset * 1440;

    for (const { openMinute, closeMinute } of shifts) {
      const start = midnight + openMinute;
      const end =
        midnight +
        closeMinute +
        (closeMinute <= openMinute ? 1440 : 0);

      // A gap means the previous continuous opening period has ended.
      if (start > openUntil) {
        if (openUntil > currentMinute) return currentShiftStatus();

        const opens = firstOpenMinute({ openMinute: start, closeMinute: end }, closureRanges);
        if (opens === undefined) continue;
        // An overnight shift can open the day after it started, once a closure ends.
        const daysAhead = Math.floor(opens / 1440);
        const openingDate = new Date(istTime.getTime() + daysAhead * DAY_MS);
        const when =
          daysAhead === 0
            ? ''
            : daysAhead <= 7
              ? // A week from today is the same weekday as today.
                text.weekday(openingDate.getUTCDay(), daysAhead === 7)
              : text.dayAndMonth(openingDate);

        if (unsureHoliday !== undefined) {
          return {
            isOpen: false,
            text: text.usuallyOpens(text.clock(opens), when) + mayDiffer(unsureHoliday, offset === 0 && !isCustomTime, text),
          };
        }

        return {
          isOpen: false,
          text: text.opens(text.clock(opens), when),
        };
      }

      // Extend the continuous opening period.
      // This merges consecutive and overlapping shifts.
      if (start <= currentMinute && end > currentMinute) {
        if (unsureHoliday === undefined) isSure = true;
        else openShiftHoliday = { name: unsureHoliday, isToday: offset === 0 && !isCustomTime };
      }
      if (openUntil === currentMinute && start <= currentMinute && end > currentMinute) {
        openSince = start;
      }
      openUntil = Math.max(openUntil, end);

      if (openUntil >= currentMinute + 7 * 1440) {
        return { isOpen: true, text: text.open24 };
      }
    }

    // A shift ending before midnight cannot connect to any later day's hours.
    if (openUntil > currentMinute && openUntil < midnight + 1440) return currentShiftStatus();

    // Preserve the holiday-specific closure message.
    if (offset === 0) {
      if (
        holiday !== undefined &&
        shifts.length === 0 &&
        schedule.some((rule) => rule.holidays)
      ) {
        if (openUntil > currentMinute) {
          return {
            isOpen: true,
            text: text.openUntil(text.clock(openUntil), ''),
          };
        }

        return {
          isOpen: false,
          text: text.closedForHoliday(holiday),
        };
      }
    }
  }

  return openUntil > currentMinute ? currentShiftStatus() : { isOpen: false, text: text.closed };
}
