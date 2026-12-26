import { CATEGORIES } from './categories.ts';
import { groupPlaces, type ListedPlace, type Place } from './places.ts';

export interface NumberedPlace {
  number: number;
  place: ListedPlace;
}

export interface NumberedGroup {
  label: string;
  places: NumberedPlace[];
}

export const OTHER_BUILDINGS = 'Other buildings';

/** Numbers places 1, 2, 3… in the order the printed index lists them. Buildings outside the directory come last. */
export function numberPlaces(places: readonly ListedPlace[]): NumberedGroup[] {
  let next = 1;
  const groups: { label: string; places: ListedPlace[] }[] = groupPlaces(places.filter((place): place is Place => !('building' in place)))
    .map(({ category, places }) => ({ label: CATEGORIES[category].label, places }));
  const others = places.filter((place) => 'building' in place);
  if (others.length) groups.push({ label: OTHER_BUILDINGS, places: others });
  return groups.map(({ label, places }) => ({
    label,
    places: places.map((place) => ({ number: next++, place })),
  }));
}

export function numberSelectedPlaces(places: readonly ListedPlace[], ids: ReadonlySet<string>): NumberedGroup[] {
  return numberPlaces(places.filter(({ properties }) => ids.has(properties.id)));
}
