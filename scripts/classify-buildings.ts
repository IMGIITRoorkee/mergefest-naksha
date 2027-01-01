import type { Feature, Position } from 'geojson';
import { isInRing, pickBuilding, type Building } from '../src/building-highlight.ts';
import { BUILDING_USES, type BuildingUse } from '../src/building-use.ts';
import { distanceToCampusBoundary, type LngLat } from '../src/campus.ts';
import type { Category } from '../src/categories.ts';
import type { Place } from '../src/places.ts';

export type Rule = 'place' | 'tag' | 'grounds' | 'name' | 'none';
export interface Classified {
  use: BuildingUse;
  rule: Rule;
  onCampus: boolean;
}

// A landmark can be anything and a stand isn't a building, so they leave the decision to the other rules.
const USE_OF_CATEGORY: Record<Category, BuildingUse | undefined> = {
  academic: 'academic',
  bhawan: 'bhawan',
  sports: 'sports',
  services: 'services',
  health: 'services',
  food: 'services',
  shops: 'services',
  'student-life': 'services',
  landmark: undefined,
  transport: undefined,
};

const USE_OF_TAG: Record<string, BuildingUse> = {
  ...allAre('academic', ['university', 'college', 'school']),
  ...allAre('bhawan', ['dormitory']),
  ...allAre('housing', ['residential', 'house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'apartments']),
  ...allAre('sports', ['sports_hall', 'sports_centre', 'stadium', 'grandstand', 'pavilion']),
  ...allAre('services', ['hospital', 'commercial', 'retail', 'supermarket', 'kiosk']),
};

export const STUDENT_HOUSING = /\b(hostel|bhawan|bhavan)\b/i;
export const ACADEMIC = /\b(department|engineering|convocation)\b/i;

function allAre(use: BuildingUse, tags: string[]): Record<string, BuildingUse> {
  return Object.fromEntries(tags.map((tag) => [tag, use]));
}

export function osmRef(feature: Feature): string {
  return `${feature.properties?.['@type']}/${feature.properties?.['@id']}`;
}

function namesOf(tags: Record<string, unknown>): string {
  return `${tags.name ?? ''} ${tags['name:en'] ?? ''}`;
}

/** The outer ring and courtyards of each part of an area. Empty for points and lines. */
function polygonsOf({ geometry }: Feature): Position[][][] {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function centreOf(feature: Feature): LngLat {
  const points = polygonsOf(feature).flatMap((rings) => rings[0] ?? []);
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  return [middle(points.map((p) => p[0]!)), middle(points.map((p) => p[1]!))];
}

function isBuilding(feature: Feature): boolean {
  const building = feature.properties?.building;
  return Boolean(building) && building !== 'no' && polygonsOf(feature).length > 0;
}

/** Whole buildings, in the form the building highlight uses, so both agree on which one a place is in. */
function toOutline(feature: Feature): Building {
  const nowhere = { west: Infinity, south: Infinity, east: Infinity, north: Infinity }; // Not cut by a tile.
  return polygonsOf(feature).map((rings) => ({
    rings: rings as LngLat[][], bounds: nowhere, cuts: [], osm: osmRef(feature), attributes: '',
  }));
}

/**
 * The use of every building that a place is on.
 * A place's own OpenStreetMap link beats a point that only happens to be there:
 * the bank inside the James Thomason Building doesn't make it a bank.
 */
function usesFromPlaces(buildings: Feature[], places: readonly Place[]): Map<string, BuildingUse> {
  const refs = new Set(buildings.map(osmRef));
  const outlines = buildings.map(toOutline);
  const linked = new Map<string, BuildingUse>();
  const atPoint = new Map<string, BuildingUse>();

  // If two places are equally sure of a building, the use listed first in BUILDING_USES wins.
  const order = Object.keys(BUILDING_USES) as BuildingUse[];
  function add(uses: Map<string, BuildingUse>, ref: string, use: BuildingUse): void {
    const current = uses.get(ref);
    if (!current || order.indexOf(use) < order.indexOf(current)) uses.set(ref, use);
  }

  for (const { properties, geometry } of places) {
    const use = USE_OF_CATEGORY[properties.category];
    if (!use) continue;
    if (properties.osm && refs.has(properties.osm)) {
      add(linked, properties.osm, use);
      continue;
    }
    const ref = pickBuilding(outlines, geometry.coordinates)?.[0]?.osm;
    if (ref) add(atPoint, ref, use);
  }
  return new Map([...atPoint, ...linked]);
}

/** What OpenStreetMap says about a piece of land, for the buildings on it that have no telling tag. */
function useOfGrounds(tags: Record<string, unknown>): BuildingUse | undefined {
  if (tags.landuse === 'education') return 'academic';
  if (tags.amenity === 'hospital') return 'services';
  if (tags.leisure === 'stadium' || tags.leisure === 'sports_centre') return 'sports';
  // Guest houses and staff housing are residential too, so the name decides.
  const isResidential = tags.landuse === 'residential' || tags.tourism === 'hostel';
  if (isResidential && STUDENT_HOUSING.test(namesOf(tags))) return 'bhawan';
  return undefined;
}

function classify(
  tags: Record<string, unknown>,
  fromPlace: BuildingUse | undefined,
  fromGrounds: BuildingUse | undefined,
  fromEatery: BuildingUse | undefined,
): Omit<Classified, 'onCampus'> {
  if (fromPlace) return { use: fromPlace, rule: 'place' };

  const isStudentHousing = STUDENT_HOUSING.test(namesOf(tags));
  for (const tag of String(tags.building).split(';').map((value) => value.trim())) {
    // "residential" covers bhawans as well as staff housing, so there the name decides.
    if (tag === 'residential' && isStudentHousing) continue;
    if (Object.hasOwn(USE_OF_TAG, tag)) return { use: USE_OF_TAG[tag]!, rule: 'tag' };
  }
  if (fromGrounds) return { use: fromGrounds, rule: 'grounds' };
  if (isStudentHousing) return { use: 'bhawan', rule: 'name' };
  if (ACADEMIC.test(namesOf(tags))) return { use: 'academic', rule: 'name' };
  if (fromEatery) return { use: fromEatery, rule: 'place' };
  return { use: 'other', rule: 'none' };
}

/**
 * Works out what each building is used for, by OSM reference. The first that applies decides:
 * a place on it, its building tag, the mapped grounds it stands in, and last its name.
 */
export function classifyBuildings(data: Feature[], places: readonly Place[]): Map<string, Classified> {
  const buildings = data.filter(isBuilding);
  // A canteen can have its own building or a corner of a bhawan, so eateries only count if nothing else does.
  const isEatery = (place: Place) => place.properties.category === 'food';
  const fromPlaces = usesFromPlaces(buildings, places.filter((place) => !isEatery(place)));
  const fromEateries = usesFromPlaces(buildings, places.filter(isEatery));
  const grounds = data.flatMap((feature) => {
    const use = isBuilding(feature) ? undefined : useOfGrounds(feature.properties ?? {});
    const rings = polygonsOf(feature).map((polygon) => polygon[0] as LngLat[]);
    return use && rings.length > 0 ? [{ use, rings }] : [];
  });

  return new Map(buildings.map((building) => {
    const ref = osmRef(building);
    const centre = centreOf(building);
    const fromPlace = fromPlaces.get(ref);
    const onCampus = distanceToCampusBoundary(centre) === 0;
    // In town, a house isn't staff housing and a college isn't ours.
    const tags = onCampus ? building.properties! : {};
    const around = onCampus ? grounds.find(({ rings }) => rings.some((ring) => isInRing(centre, ring))) : undefined;
    return [ref, { ...classify(tags, fromPlace, around?.use, fromEateries.get(ref)), onCampus }];
  }));
}

/** How many campus buildings each rule caught, for the build log. */
export function summarize(classified: Map<string, Classified>): Record<string, Record<string, number>> {
  const table: Record<string, Record<string, number>> = {};
  for (const { use, rule, onCampus } of classified.values()) {
    const row = (table[onCampus ? rule : `${rule} (off campus)`] ??= {});
    row[use] = (row[use] ?? 0) + 1;
  }
  return table;
}
