import { groupPlaces, type Place, type PlaceGroup } from './places.ts';

export interface NumberedPlace {
  number: number;
  place: Place;
}

export interface NumberedGroup {
  category: PlaceGroup['category'];
  places: NumberedPlace[];
}

/** Numbers places 1, 2, 3… in the order the printed index lists them. */
export function numberPlaces(places: Place[]): NumberedGroup[] {
  let next = 1;
  return groupPlaces(places).map(({ category, places }) => ({
    category,
    places: places.map((place) => ({ number: next++, place })),
  }));
}

export function numberSelectedPlaces(places: Place[], ids: ReadonlySet<string>): NumberedGroup[] {
  return numberPlaces(places.filter(({ properties }) => ids.has(properties.id)));
}
