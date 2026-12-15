// Every place in data/places.geojson has one of these categories.
// To add a category, add it here with a label and a colour that reads well on the map.
export const CATEGORIES = {
  academic: { label: 'Academic', color: '#1b435e', darkColor: '#5ba4cf' },
  bhawan: { label: 'Bhawan', color: '#8a4b2a', darkColor: '#e08b5e' },
  'student-life': { label: 'Student life', color: '#b3366b', darkColor: '#eb6b9f' },
  sports: { label: 'Sports', color: '#2f7d32', darkColor: '#57c25b' },
  health: { label: 'Health', color: '#c62828', darkColor: '#f26b6b' },
  services: { label: 'Services', color: '#5e35b1', darkColor: '#a482eb' },
  landmark: { label: 'Landmark', color: '#8f6500', darkColor: '#eab638' },
} as const;

export type Category = keyof typeof CATEGORIES;

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && Object.hasOwn(CATEGORIES, value);
}
