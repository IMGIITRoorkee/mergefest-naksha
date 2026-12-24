import { distanceMeters, type LngLat } from './campus.ts';
import type { Place } from './places.ts';

export const NEAR_ME_LIMIT = 5;

export interface NearMePlace {
  place: Place;
  meters: number;
}

/** Returns the five nearest places, sorted by straight-line distance. */
export function nearestPlaces(
  location: LngLat,
  places: readonly Place[],
  limit = NEAR_ME_LIMIT,
): NearMePlace[] {
  return places
    .map((place) => ({
      place,
      meters: distanceMeters(location, place.geometry.coordinates),
    }))
    .sort((a, b) =>
      Math.round(a.meters * 100) - Math.round(b.meters * 100)
      || a.place.properties.name.localeCompare(b.place.properties.name, 'en')
      || a.place.properties.id.localeCompare(b.place.properties.id, 'en'))
    .slice(0, limit);
}

/** Formats a straight-line distance for the Near me list. */
export function formatNearMeDistance(meters: number): string {
  if (meters < 10) return 'nearby';
  return `about ${Math.round(meters / 10) * 10} m`;
}
