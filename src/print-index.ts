import { groupPlaces, type ListedPlace, type Place } from './places.ts';
import type { Line } from './text.ts';

export interface NumberedPlace {
  number: number;
  place: ListedPlace;
}

export interface NumberedGroup {
  label: Line;
  places: NumberedPlace[];
}

/** Numbers places 1, 2, 3… in the order the printed index lists them. Buildings outside the directory come last. */
export function numberPlaces(places: readonly ListedPlace[]): NumberedGroup[] {
  let next = 1;
  const groups: { label: Line; places: ListedPlace[] }[] = groupPlaces(places.filter((place): place is Place => !('building' in place)))
    .map(({ category, places }) => ({ label: (text) => text.category(category), places }));
  const others = places.filter((place) => 'building' in place);
  if (others.length) groups.push({ label: (text) => text.otherListed, places: others });
  return groups.map(({ label, places }) => ({
    label,
    places: places.map((place) => ({ number: next++, place })),
  }));
}

export function numberSelectedPlaces(places: readonly ListedPlace[], ids: ReadonlySet<string>): NumberedGroup[] {
  return numberPlaces(places.filter(({ properties }) => ids.has(properties.id)));
}
