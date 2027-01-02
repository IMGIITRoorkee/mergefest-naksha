import { venueClosedNote, type Closure } from './closures.ts';
import { formatDay, formatEventTime, isOnNow, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';
import { en, type Text } from './text-en.ts';

export interface EventRow {
  title: string;
  url?: string;
  time: string; // "6:00 pm – 8:00 pm"
  placeId?: string;
  choose?: () => void;
  placeName: string | undefined; // undefined if the place is no longer on the map
  onNow: boolean;
  note?: string; // "Venue closed until 8:00 pm. Check with the organisers."
}

/**
 * One row for each event, in the order given. `now` is null when previewing another day,
 * so nothing is marked "On now".
 */
export function eventRows(
  events: CampusEvent[],
  places: Place[],
  now: number | null,
  closures: readonly Closure[] = [],
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  text: Text = en,
): EventRow[] {
  const names = new Map(places.map((place) => [place.properties.id, getPlaceName(place)]));
  return events.map((event) => ({
    title: event.title,
    url: event.url,
    time: formatEventTime(event, false, text),
    placeId: event.place,
    placeName: names.get(event.place),
    onNow: now !== null && isOnNow(event, now),
    note: venueClosedNote(event, closures, text),
  }));
}

/** The heading of the list, which says which day it shows. */
export function eventsHeading(previewDay: string | null, text: Text = en): string {
  return previewDay ? text.whatsOn(formatDay(previewDay, text)) : text.whatsOnToday;
}

/** What the list of events says: see `ListText` in today-list.ts. */
export function eventListText(closures: readonly Closure[]) {
  return {
    heading: eventsHeading,
    rows: (events: CampusEvent[], places: Place[], now: number | null, getPlaceName?: (place: Place) => string, text?: Text) =>
      eventRows(events, places, now, closures, getPlaceName, text),
  };
}
