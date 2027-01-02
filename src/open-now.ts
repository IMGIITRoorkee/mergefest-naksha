import { findHoliday, type Holiday } from './holidays.ts';
import { dateInIst, getOpeningStatus, parseOpeningHours } from './opening-hours.ts';
import type { Place } from './places.ts';
import { previewTimeFrom } from './solar.ts';
import { en, type Text } from './text-en.ts';

const IST_OFFSET_MS = 330 * 60_000;

/**
 * Returns the IDs of places that are open at `now` according to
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

/** Formats `time` as `YYYY-MM-DDTHH:mm` in Indian Standard Time (+05:30). */
export function formatIstInputValue(time: Date): string {
  const shifted = new Date(time.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hour = String(shifted.getUTCHours()).padStart(2, '0');
  const minute = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/** Parses `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DDTHH:mm:ss`) as an IST Date. */
export function parseIstInputValue(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = previewTimeFrom(`?time=${encodeURIComponent(trimmed)}`);
  return ms === null ? null : new Date(ms);
}

/** Formats `time` in Roorkee / IST for banners and filter notes (e.g. "Mon, 21 Dec · 21:00 IST"). */
export function formatChosenTimeLabel(time: Date, text: Text = en): string {
  return text.moment(time);
}

/** What the filter shows. On a holiday it also says which places it leaves out. */
export function openNowNoteText(
  now: Date,
  holidays: readonly Holiday[],
  isCustomTime = false,
  text: Text = en,
): string {
  const note = isCustomTime ? text.showingOpenAt(formatChosenTimeLabel(now, text)) : text.showingOpenNow;
  const holiday = findHoliday(dateInIst(now), holidays);
  if (!holiday) return note;
  return `${note} ${isCustomTime ? text.leftOutOn(holiday.name) : text.leftOutToday(holiday.name)}`;
}
