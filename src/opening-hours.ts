import type { Holiday } from './holidays.ts';

const SHORT_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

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
    return { days: ALL_DAYS, weeks: null, holidays: false, shifts: [{ openMinute: 0, closeMinute: 1440 }] };
  }

  const spaceIndex = rule.search(/\s+/);
  if (spaceIndex === -1) return null;

  const dayText = rule.slice(0, spaceIndex);
  const shifts = parseShifts(rule.slice(spaceIndex + 1).trim());
  if (!shifts) return null;

  const weekly = WEEK_PART_PATTERN.exec(dayText);
  if (weekly) {
    const day = SHORT_DAYS.indexOf(weekly[1] as (typeof SHORT_DAYS)[number]) as DayNumber;
    return { days: [day], weeks: weekly[2]!.split(',').map(Number), holidays: false, shifts };
  }

  // PH can stand alone or in a list with weekdays, such as Su,PH.
  const parts = dayText.split(',');
  const weekdays = parts.filter((part) => part !== 'PH');
  const days = weekdays.length > 0 ? parseDays(weekdays.join(',')) : [];
  return days ? { days, weeks: null, holidays: weekdays.length < parts.length, shifts } : null;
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
  const daysInMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const week = Math.ceil(dayOfMonth / 7);
  const weekFromEnd = -(Math.floor((daysInMonth - dayOfMonth) / 7) + 1);

  const rule = schedule.findLast(
    (r) =>
      (r.holidays && isHoliday) ||
      (r.days.includes(day) && (r.weeks === null || r.weeks.includes(week) || r.weeks.includes(weekFromEnd))),
  );
  return rule?.shifts ?? [];
}

function formatClockTime(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(wrapped / 60);
  const minutes = wrapped % 60;
  const suffix = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return minutes === 0 ? `${hours12} ${suffix}` : `${hours12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

export interface OpeningStatus {
  isOpen: boolean;
  text: string;
}

/**
 * Checks whether a place is open at `now`, always using Indian Standard Time (UTC+5:30).
 */
export function getOpeningStatus(
  schedule: Schedule,
  now: Date = new Date(),
  holidays: Holiday[] = [],
): OpeningStatus {
  const isAlwaysOpen =
    schedule.every(
      (rule) =>
        rule.weeks === null &&
        rule.shifts.length === 1 &&
        rule.shifts[0]!.openMinute === 0 &&
        rule.shifts[0]!.closeMinute === 1440,
    ) && ALL_DAYS.every((day) => schedule.some((rule) => rule.days.includes(day)));
  if (isAlwaysOpen) return { isOpen: true, text: 'Open 24 hours' };

  // Convert UTC time to IST by adding 5 hours 30 minutes (330 minutes).
  const istTime = new Date(now.getTime() + 330 * 60_000);
  const dateAfter = (days: number) => new Date(istTime.getTime() + days * DAY_MS);
  // Dates include the year, so an out-of-date list matches nothing and places keep their usual hours.
  const holidayName = (date: Date) => holidays.find((h) => h.date === date.toISOString().slice(0, 10))?.name;
  const shiftsAfter = (days: number) => {
    const date = dateAfter(days);
    return shiftsOn(schedule, date, holidayName(date) !== undefined);
  };
  const currentMinute = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();

  // Check if still open from yesterday's overnight shift (e.g. 14:00-02:00)
  for (const shift of shiftsAfter(-1)) {
    if (shift.closeMinute <= shift.openMinute && currentMinute < shift.closeMinute) {
      return { isOpen: true, text: `Open · closes at ${formatClockTime(shift.closeMinute)}` };
    }
  }

  // Check if currently open during one of today's shifts
  const today = shiftsAfter(0);
  for (const shift of today) {
    const closesNextDay = shift.closeMinute <= shift.openMinute;
    if (currentMinute >= shift.openMinute && (closesNextDay || currentMinute < shift.closeMinute)) {
      return { isOpen: true, text: `Open · closes at ${formatClockTime(shift.closeMinute)}` };
    }
  }

  // Give the reason when a holiday is why there are no hours today.
  const holiday = holidayName(istTime);
  if (holiday !== undefined && today.length === 0 && schedule.some((rule) => rule.holidays)) {
    return { isOpen: false, text: `Closed today · ${holiday}` };
  }

  // Closed right now: check if it opens later today
  for (const shift of today) {
    if (shift.openMinute > currentMinute) {
      return { isOpen: false, text: `Closed · opens at ${formatClockTime(shift.openMinute)}` };
    }
  }

  // Otherwise find the next date with opening hours. A rule such as Sa[5] can be months away.
  for (let daysAhead = 1; daysAhead <= 100; daysAhead++) {
    const date = dateAfter(daysAhead);
    const first = shiftsAfter(daysAhead)[0];
    if (!first) continue;
    // Past a week, a weekday name alone would be read as the coming one, so give the date.
    const when =
      daysAhead <= 7
        ? DAY_NAMES[date.getUTCDay()]
        : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { isOpen: false, text: `Closed · opens ${when} at ${formatClockTime(first.openMinute)}` };
  }

  return { isOpen: false, text: 'Closed' };
}