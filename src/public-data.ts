// Builds the files that other apps can fetch: places.geojson, categories.json, events.json and events.ics.
import { calendarFeed, type FeedEvent } from './calendar.ts';
import { CATEGORIES } from './categories.ts';
import { checkEvents, type CampusEvent } from './events.ts';
import { formatPlaceHash } from './place-link.ts';
import { validatePlaces, type PlaceCollection } from './places.ts';

export interface PublicCategory {
  key: string;
  label: string;
  color: string;
}

// One entry per category, in the same order as CATEGORIES.
export function categoriesJson(): PublicCategory[] {
  return Object.entries(CATEGORIES).map(([key, info]) => ({
    key,
    label: info.label,
    color: info.color,
  }));
}

// Returns the places file unchanged if it's valid. Throws otherwise, so a broken file is never published.
export function checkedPlaces(text: string): string {
  const errors = validatePlaces(JSON.parse(text));
  if (errors.length > 0) {
    throw new Error(`data/places.geojson has problems:\n${errors.join('\n')}`);
  }
  return text;
}

export interface PublicEvent extends CampusEvent {
  /** The name of the place it's at. */
  venue: string;
  /** Opens the map on that place. */
  placeUrl: string;
}

/**
 * Builds events.json and events.ics from the two data files. `siteUrl` is the map's address, ending in "/".
 * Throws if either data file is broken, so a broken feed is never published.
 */
export function eventFiles(
  eventsText: string,
  placesText: string,
  siteUrl: string,
  now: Date,
): { 'events.json': string; 'events.ics': string } {
  const places = JSON.parse(checkedPlaces(placesText)) as PlaceCollection;
  const names = new Map(places.features.map(({ properties }) => [properties.id, properties.name]));
  const data: unknown = JSON.parse(eventsText);
  const errors = checkEvents(data, new Set(names.keys()));
  if (errors.length > 0) {
    throw new Error(`data/events.json has problems:\n${errors.join('\n')}`);
  }
  const feed: FeedEvent[] = (data as CampusEvent[]).map((event) => ({
    event,
    venue: names.get(event.place)!,
    placeUrl: siteUrl + formatPlaceHash(event.place),
  }));
  const list: PublicEvent[] = feed.map(({ event, venue, placeUrl }) => ({ ...event, venue, placeUrl }));
  return {
    'events.json': JSON.stringify(list, null, 2) + '\n',
    'events.ics': calendarFeed(feed, now),
  };
}
