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

export type WeeklySchedule = Record<DayNumber, Shift[]>;

const TIME_RANGE_PATTERN = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/;
const DAY_PART_PATTERN = /^(Su|Mo|Tu|We|Th|Fr|Sa)(?:-(Su|Mo|Tu|We|Th|Fr|Sa))?$/;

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

/**
 * Parses an OpenStreetMap opening_hours string into a weekly schedule.
 * Returns null if the format is invalid.
 */
export function parseOpeningHours(raw: string): WeeklySchedule | null {
  const text = raw.trim();
  if (!text) return null;

  const schedule: WeeklySchedule = {
    0: [],
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  };

  if (text === '24/7') {
    for (let day = 0; day < 7; day++) {
      schedule[day as DayNumber].push({ openMinute: 0, closeMinute: 1440 });
    }
    return schedule;
  }

  const rules = text
    .split(';')
    .map((rule) => rule.trim())
    .filter(Boolean);
  if (rules.length === 0) return null;

  for (const rule of rules) {
    const spaceIndex = rule.search(/\s+/);
    if (spaceIndex === -1) return null;

    const dayText = rule.slice(0, spaceIndex).trim();
    const timeText = rule.slice(spaceIndex + 1).trim();

    const days = parseDays(dayText);
    if (!days || days.length === 0) return null;

    const shifts: Shift[] = [];
    for (const rangeText of timeText.split(',')) {
      const match = TIME_RANGE_PATTERN.exec(rangeText.trim());
      if (!match) return null;

      const openMinute = toMinutes(match[1]!, match[2]!, false);
      const closeMinute = toMinutes(match[3]!, match[4]!, true);
      if (openMinute === null || closeMinute === null) return null;

      shifts.push({ openMinute, closeMinute });
    }

    for (const day of days) {
      schedule[day].push(...shifts);
    }
  }

  for (let day = 0; day < 7; day++) {
    schedule[day as DayNumber].sort((a, b) => a.openMinute - b.openMinute);
  }

  return schedule;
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
export function getOpeningStatus(schedule: WeeklySchedule, now: Date = new Date()): OpeningStatus {
  const isAlwaysOpen = ([0, 1, 2, 3, 4, 5, 6] as DayNumber[]).every(
    (day) =>
      schedule[day].length === 1 &&
      schedule[day][0]!.openMinute === 0 &&
      schedule[day][0]!.closeMinute === 1440,
  );
  if (isAlwaysOpen) return { isOpen: true, text: 'Open 24 hours' };

  // Convert UTC time to IST by adding 5 hours 30 minutes (330 minutes).
  const istTime = new Date(now.getTime() + 330 * 60_000);
  const today = istTime.getUTCDay() as DayNumber;
  const yesterday = ((today + 6) % 7) as DayNumber;
  const currentMinute = istTime.getUTCHours() * 60 + istTime.getUTCMinutes();

  // Check if still open from yesterday's overnight shift (e.g. 14:00-02:00)
  for (const shift of schedule[yesterday]) {
    if (shift.closeMinute <= shift.openMinute && currentMinute < shift.closeMinute) {
      return { isOpen: true, text: `Open · closes at ${formatClockTime(shift.closeMinute)}` };
    }
  }

  // Check if currently open during one of today's shifts
  for (const shift of schedule[today]) {
    const closesNextDay = shift.closeMinute <= shift.openMinute;
    if (closesNextDay) {
      if (currentMinute >= shift.openMinute) {
        return { isOpen: true, text: `Open · closes at ${formatClockTime(shift.closeMinute)}` };
      }
    } else if (currentMinute >= shift.openMinute && currentMinute < shift.closeMinute) {
      return { isOpen: true, text: `Open · closes at ${formatClockTime(shift.closeMinute)}` };
    }
  }

  // Closed right now: check if it opens later today
  for (const shift of schedule[today]) {
    if (shift.openMinute > currentMinute) {
      return { isOpen: false, text: `Closed · opens at ${formatClockTime(shift.openMinute)}` };
    }
  }

  // Otherwise find the next day in the week with opening hours
  for (let daysAhead = 1; daysAhead <= 7; daysAhead++) {
    const nextDay = ((today + daysAhead) % 7) as DayNumber;
    if (schedule[nextDay].length > 0) {
      const nextOpen = schedule[nextDay][0]!.openMinute;
      return { isOpen: false, text: `Closed · opens ${DAY_NAMES[nextDay]} at ${formatClockTime(nextOpen)}` };
    }
  }

  return { isOpen: false, text: 'Closed' };
}
