export interface Holiday {
  date: string; // YYYY-MM-DD, the day in India
  name: string;
}

function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(`${date}T00:00:00Z`);
  // JavaScript reads 30 February as a day in March, so check that the date reads back the same.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date);
}

/** Finds the holiday entry for an IST calendar date (`YYYY-MM-DD`), if any. */
export function findHoliday(date: string, holidays: readonly Holiday[]): Holiday | undefined {
  return holidays.find((holiday) => holiday.date === date);
}

/** Formats the institute holiday banner text for `date` (`YYYY-MM-DD`), or null on non-holidays. */
export function formatHolidayNotice(date: string, holidays: readonly Holiday[]): string | null {
  const holiday = findHoliday(date, holidays);
  if (!holiday) return null;
  return `Institute holiday today: ${holiday.name} — office and bank hours follow holiday rules`;
}

/** Every problem with data/holidays.json. An empty list means the file is fine. */
export function checkHolidays(data: unknown): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of holidays.'];
  const errors: string[] = [];
  const seen = new Set<string>();
  data.forEach((item: unknown, index) => {
    const where = `Holiday ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${where}: must be an object with a date and a name.`);
      return;
    }
    const { date, name, ...rest } = item as Record<string, unknown>;
    for (const key of Object.keys(rest)) errors.push(`${where}: unknown property "${key}".`);
    if (typeof name !== 'string' || name.trim() === '') errors.push(`${where}: "name" is missing.`);
    if (typeof date !== 'string' || !isRealDate(date)) {
      errors.push(`${where}: "date" must be a real date written as YYYY-MM-DD.`);
    } else if (seen.has(date)) {
      errors.push(`${where}: ${date} is listed twice.`);
    } else {
      seen.add(date);
    }
  });
  return errors;
}
