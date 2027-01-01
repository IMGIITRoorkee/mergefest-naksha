// Every place in data/places.geojson has one of these categories.
// To add a category, add it here with a label, light/dark colours, and a 24x24 SVG icon that reads well on the map.
//
// `services` (tool) and `landmark` (star) are from Feather (https://github.com/feathericons/feather):
// MIT License - Copyright (c) 2013-present Cole Bemis
// All other icons are custom 24x24 inline SVGs written for this repository (MIT License).
export interface CategoryInfo {
  label: string;
  searchTerms: readonly [string, ...string[]];
  color: string;
  darkColor: string;
  icon: string;
}

export const CATEGORIES = {
  academic: {
    label: 'Academic',
    searchTerms: ['academic', 'academics'],
    color: '#1b435e',
    darkColor: '#5ba4cf',
    // Open book
    icon: '<path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/>',
  },
  bhawan: {
    label: 'Bhawan',
    searchTerms: ['bhawan', 'hostel', 'dormitory'],
    color: '#8a4b2a',
    darkColor: '#e08b5e',
    // Bed
    icon: '<path d="M3 7v11"/><path d="M21 18v-5a2 2 0 0 0-2-2H3"/><path d="M3 15h18"/><circle cx="7.5" cy="9.5" r="1.5"/>',
  },
  'student-life': {
    label: 'Student life',
    searchTerms: ['student life', 'activities'],
    color: '#b3366b',
    darkColor: '#eb6b9f',
    // Coffee mug
    icon: '<path d="M4 8h11v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M15 9h2.5a2.5 2.5 0 0 1 0 5H15"/>',
  },
  sports: {
    label: 'Sports',
    searchTerms: ['sports', 'recreation'],
    color: '#2f7d32',
    darkColor: '#57c25b',
    // Trophy
    icon: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/><path d="M12 14v5"/><path d="M8 20h8"/>',
  },
  health: {
    label: 'Health',
    searchTerms: ['health', 'medical'],
    color: '#c62828',
    darkColor: '#f26b6b',
    // Medical cross
    icon: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  },
  services: {
    label: 'Services',
    searchTerms: ['services'],
    color: '#5e35b1',
    darkColor: '#a482eb',
    // Wrench
    icon: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  },
  landmark: {
    label: 'Landmark',
    searchTerms: ['landmark'],
    color: '#8f6500',
    darkColor: '#eab638',
    // Star
    icon: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  },
  food: {
    label: 'Food',
    searchTerms: ['food', 'eatery', 'canteen', 'cafe', 'restaurant'],
    color: '#0049f5',
    darkColor: '#30f0f0',
    // Fork and knife
    icon: '<path d="M5 3v7a3 3 0 0 0 6 0V3"/><path d="M8 3v18"/><path d="M17 3v18"/><path d="M17 3c2 1.5 2.5 5 2.5 7H17"/>',
  },
  shops: {
    label: 'Shops',
    searchTerms: ['shops', 'store', 'market'],
    color: '#3c0000',
    darkColor: '#ffff87',
    // Shopping bag
    icon: '<path d="M5 8h14l1 13H4z"/><path d="M8.5 11V7a3.5 3.5 0 0 1 7 0v4"/>',
  },
  transport: {
    label: 'Transport',
    searchTerms: ['transport', 'e-rickshaw', 'e rickshaw', 'rickshaw', 'auto', 'taxi'],
    color: '#5a005a',
    darkColor: '#ffc3ff',
    // E-rickshaw
    icon: '<path d="M4.5 18H3V5h11l6 7v6h-1.5"/><path d="M13.5 18h-4"/><path d="M3 12h17"/><path d="M11 5v7"/><circle cx="7" cy="18" r="2.5"/><circle cx="16" cy="18" r="2.5"/>',
  },
} as const satisfies Record<string, CategoryInfo>;

export type Category = keyof typeof CATEGORIES;

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && Object.hasOwn(CATEGORIES, value);
}
