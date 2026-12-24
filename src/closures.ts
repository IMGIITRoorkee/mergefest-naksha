// Places that are closed for a limited time: see data/closures.json.
import { formatDay, formatEventTime, formatTime, isHttpsLink, isRealDateTime, istDay, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

/** A closure has the same dates as an event, plus the reason it is closed. */
export interface Closure extends CampusEvent {
  reason: string;
}

const KNOWN_PROPERTIES = new Set(['title', 'place', 'start', 'end', 'reason', 'url']);

/**
 * Checks parsed closures.json and returns one message per problem.
 * An empty list means the data is fine.
 */
export function checkClosures(data: unknown, placeIds: ReadonlySet<string>): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of closures. Use [] for no closures.'];
  const errors: string[] = [];
  data.forEach((item: unknown, index: number) => {
    const where = `Closure ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${where}: must be an object with a title, place, start, end and reason.`);
      return;
    }
    const closure = item as Record<string, unknown>;
    for (const key of Object.keys(closure)) {
      if (!KNOWN_PROPERTIES.has(key)) errors.push(`${where}: unknown property "${key}".`);
    }
    for (const key of ['title', 'reason']) {
      const value = closure[key];
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${where}: "${key}" is missing.`);
    }
    if (typeof closure.place !== 'string' || !placeIds.has(closure.place)) {
      errors.push(`${where}: "place" must be the id of a place in data/places.geojson.`);
    }
    for (const key of ['start', 'end']) {
      if (!isRealDateTime(closure[key])) {
        errors.push(`${where}: "${key}" must be a real date and time with its offset, like "2026-12-20T18:00+05:30".`);
      }
    }
    if (isRealDateTime(closure.start) && isRealDateTime(closure.end) && Date.parse(closure.end) <= Date.parse(closure.start)) {
      errors.push(`${where}: "end" must be after "start".`);
    }
    if (closure.url !== undefined && !isHttpsLink(closure.url)) {
      errors.push(`${where}: "url" must be a link that starts with https://.`);
    }
  });
  return errors;
}

/** "6:00 pm" on the day shown, or "Mon, 21 Dec, 6:00 pm" on another day. */
function timeOnDay(iso: string, day: string): string {
  return istDay(Date.parse(iso)) === day ? formatTime(iso) : `${formatDay(istDay(Date.parse(iso)))}, ${formatTime(iso)}`;
}

/** "Closed until 6:00 pm", "Closed from 6:00 pm" before it starts, or the whole time when previewing another day (`now` null). */
export function closedNote(closure: Closure, now: number | null): string {
  if (now === null) return `Closed ${formatEventTime(closure)}`;
  const today = istDay(now);
  return Date.parse(closure.start) > now ? `Closed from ${timeOnDay(closure.start, today)}` : `Closed until ${timeOnDay(closure.end, today)}`;
}

/** The heading of the list, which says which day it shows. */
export function closedHeading(previewDay: string | null): string {
  return previewDay ? `Closed ${formatDay(previewDay)}` : 'Closed today';
}

/** One row for each closure, for the same list the events use. The reason is in the place's popup. */
export function closureRows(
  closures: Closure[],
  places: Place[],
  now: number | null,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
) {
  const names = new Map(places.map((place) => [place.properties.id, getPlaceName(place)]));
  return closures.map((closure) => ({
    title: closure.title,
    url: closure.url,
    time: closedNote(closure, now),
    placeId: closure.place,
    placeName: names.get(closure.place),
    onNow: false,
  }));
}

/** Whether one of these closures is on at this time, so the place is closed. */
export function isClosedAt(closures: Closure[], now: number): boolean {
  return closures.some((closure) => Date.parse(closure.start) <= now && now < Date.parse(closure.end));
}

/** What the list of closures says: see `ListText` in today-list.ts. */
export const closedText = { label: 'Closed', heading: closedHeading, rows: closureRows };
