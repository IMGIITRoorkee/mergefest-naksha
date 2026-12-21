import type { ExpressionSpecification } from 'maplibre-gl';

// What a building is used for, as tiles store it in `use`.
// scripts/classify-buildings.ts works it out when the tiles are built.
// Labels need 4.5:1 on these colours, and place dots and the building highlight 3:1. Tests check that.
export const BUILDING_USES = {
  academic: { label: 'Academic', color: '#b9cdf2', darkColor: '#2a4684' },
  bhawan: { label: 'Bhawan', color: '#f3c8aa', darkColor: '#653a27' },
  housing: { label: 'Staff housing', color: '#e6e39a', darkColor: '#4e4a18' },
  sports: { label: 'Sports', color: '#aeda9c', darkColor: '#235031' },
  services: { label: 'Services', color: '#e2c6ec', darkColor: '#573a72' },
  other: { label: 'Other', color: '#ded9d1', darkColor: '#354555' },
} as const satisfies Record<string, { label: string; color: string; darkColor: string }>;

export type BuildingUse = keyof typeof BUILDING_USES;

export function isBuildingUse(value: unknown): value is BuildingUse {
  return typeof value === 'string' && Object.hasOwn(BUILDING_USES, value);
}

/** A building's colour. Works for flat fills and for 3D extrusions. Tiles made before `use` show as "other". */
export function buildingColor(dark: boolean): ExpressionSpecification {
  const key = dark ? 'darkColor' : 'color';
  const { other, ...uses } = BUILDING_USES;
  return [
    'match',
    ['get', 'use'],
    ...Object.entries(uses).flatMap(([use, colors]) => [use, colors[key]]),
    other[key],
  ] as unknown as ExpressionSpecification;
}
