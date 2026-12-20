import { findHoliday, type Holiday } from './holidays.ts';
import { dateInIst, getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import type { Place } from './places.ts';

/**
 * Returns the IDs of places that are currently open according to
 * parseOpeningHours + getOpeningStatus (matching the place popup).
 * Places without parseable opening_hours are excluded, and so are places
 * whose hours may differ because of a holiday.
 */
export function getOpenPlaceIds(
  places: readonly Place[],
  now: Date,
  holidays: Holiday[] = [],
): string[] {
  const openIds: string[] = [];
  for (const place of places) {
    const raw = place.properties.opening_hours;
    const schedule = raw ? parseOpeningHours(raw) : undefined;
    if (!schedule) continue;
    if (getOpeningStatus(schedule, now, holidays).isOpen) {
      openIds.push(place.properties.id);
    }
  }
  return openIds;
}

/** What the filter shows. On a holiday it also says which places it leaves out. */
export function openNowNoteText(now: Date, holidays: readonly Holiday[]): string {
  const text = 'Showing only places with known opening hours that are open right now.';
  const holiday = findHoliday(dateInIst(now), holidays);
  return holiday ? `${text} Places whose hours may differ today (${holiday.name}) are left out.` : text;
}
