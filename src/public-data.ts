// Builds the files that other apps can fetch: places.geojson and categories.json.
import { CATEGORIES } from './categories.ts';
import { validatePlaces } from './places.ts';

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