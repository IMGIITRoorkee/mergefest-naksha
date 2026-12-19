import type { Holiday } from './holidays.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import type { Place } from './places.ts';

/**
 * Returns the IDs of places that are currently open according to
 * parseOpeningHours + getOpeningStatus (matching the place popup).
 * Places without parseable opening_hours are excluded.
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
