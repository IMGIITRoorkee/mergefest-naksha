import { isOnCampus, type LngLat } from './campus.ts';
import { CATEGORIES, isCategory, type Category } from './categories.ts';

export type Importance = 1 | 2 | 3;

export interface PlaceProperties {
  id: string;
  name: string;
  category: Category;
  osm?: string;
  importance?: Importance;
}

export interface Place {
  type: 'Feature';
  properties: PlaceProperties;
  geometry: { type: 'Point'; coordinates: LngLat };
}

export interface PlaceCollection {
  type: 'FeatureCollection';
  features: Place[];
}

export interface RankedPlaceProperties extends PlaceProperties {
  _importance: Importance;
  _sortKey: number;
}

export interface RankedPlace {
  type: 'Feature';
  properties: RankedPlaceProperties;
  geometry: { type: 'Point'; coordinates: LngLat };
}

export interface RankedPlaceCollection {
  type: 'FeatureCollection';
  features: RankedPlace[];
}

export interface PlaceGroup {
  category: Category;
  places: Place[];
}

const CATEGORY_DEFAULT_IMPORTANCE: Record<Category, Importance> = {
  academic: 1,
  landmark: 1,
  health: 1,
  bhawan: 2,
  'student-life': 2,
  sports: 2,
  services: 3,
};

export function placeImportance(place: Pick<Place, 'properties'>): Importance {
  return place.properties.importance ?? CATEGORY_DEFAULT_IMPORTANCE[place.properties.category];
}

export function rankPlaces(collection: PlaceCollection): RankedPlaceCollection {
  const sorted = [...collection.features].sort((a, b) => {
    const diff = placeImportance(a) - placeImportance(b);
    if (diff !== 0) return diff;
    return a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' });
  });

  const rankById = new Map<string, number>();
  sorted.forEach((place, index) => rankById.set(place.properties.id, index));

  return {
    type: 'FeatureCollection',
    features: collection.features.map((place) => {
      const importance = placeImportance(place);
      const rank = rankById.get(place.properties.id) ?? 0;
      return {
        ...place,
        properties: {
          ...place.properties,
          _importance: importance,
          _sortKey: -(4 - importance) * 1000 + rank,
        },
      };
    }),
  };
}

export function groupPlaces(places: Place[]): PlaceGroup[] {
  return (Object.keys(CATEGORIES) as Category[])
    .map((category) => ({
      category,
      places: places
        .filter((place) => place.properties.category === category)
        .sort((a, b) =>
          a.properties.name.localeCompare(b.properties.name, 'en', { numeric: true, sensitivity: 'base' }),
        ),
    }))
    .filter((group) => group.places.length > 0);
}

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const OSM_PATTERN = /^(node|way|relation)\/[1-9][0-9]*$/;
const KNOWN_PROPERTIES = new Set(['id', 'name', 'category', 'osm', 'importance']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isImportance(value: unknown): value is Importance {
  return value === 1 || value === 2 || value === 3;
}

export function validatePlaces(data: unknown): string[] {
  if (!isObject(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    return ['The file must be a GeoJSON FeatureCollection with a "features" list.'];
  }

  const errors: string[] = [];
  const seen = new Set<string>();

  data.features.forEach((feature: unknown, index: number) => {
    const where = `Feature ${index + 1}`;
    if (!isObject(feature) || feature.type !== 'Feature') {
      errors.push(`${where}: must be a GeoJSON Feature.`);
      return;
    }

    const props = feature.properties;
    if (!isObject(props)) {
      errors.push(`${where}: has no "properties".`);
      return;
    }
    const label = typeof props.id === 'string' && props.id ? `"${props.id}"` : where;

    if (typeof props.id !== 'string' || !ID_PATTERN.test(props.id)) {
      errors.push(`${label}: "id" must be lowercase words joined by hyphens, like "central-library".`);
    } else if (seen.has(props.id)) {
      errors.push(`${label}: another place already uses this id.`);
    } else {
      seen.add(props.id);
    }

    if (typeof props.name !== 'string' || props.name.trim() === '') {
      errors.push(`${label}: "name" is missing.`);
    } else if (props.name !== props.name.trim()) {
      errors.push(`${label}: "name" has spaces at the start or end.`);
    }

    if (!isCategory(props.category)) {
      const allowed = Object.keys(CATEGORIES).join(', ');
      errors.push(`${label}: "category" must be one of: ${allowed}.`);
    }

    if (props.osm !== undefined && (typeof props.osm !== 'string' || !OSM_PATTERN.test(props.osm))) {
      errors.push(`${label}: "osm" must look like "way/289730185" (node, way or relation, then the id).`);
    }

    if (props.importance !== undefined && !isImportance(props.importance)) {
      errors.push(`${label}: "importance" must be 1 (major landmark), 2 (standard), or 3 (minor).`);
    }

    for (const key of Object.keys(props)) {
      if (!KNOWN_PROPERTIES.has(key)) {
        errors.push(`${label}: unknown property "${key}". New properties must be added to src/places.ts first.`);
      }
    }

    const geometry = feature.geometry;
    if (!isObject(geometry) || geometry.type !== 'Point') {
      errors.push(`${label}: "geometry" must be a Point.`);
      return;
    }
    const coords = geometry.coordinates;
    if (
      !Array.isArray(coords) ||
      coords.length !== 2 ||
      !coords.every((n) => typeof n === 'number' && Number.isFinite(n))
    ) {
      errors.push(`${label}: "coordinates" must be [longitude, latitude].`);
    } else if (!isOnCampus(coords as LngLat)) {
      const flipped = isOnCampus([coords[1], coords[0]] as LngLat);
      errors.push(
        flipped
          ? `${label}: longitude and latitude are swapped. GeoJSON puts longitude (about 77.89) first.`
          : `${label}: is outside the IITR campus.`,
      );
    }
  });

  return errors;
}

export function formatPlaces(collection: PlaceCollection): string {
  const lines = collection.features.map((f) => {
    const { id, name, category, osm, importance } = f.properties;
    const properties: PlaceProperties = {
      id,
      name,
      category,
      ...(osm ? { osm } : {}),
      ...(importance !== undefined ? { importance } : {}),
    };
    const [lng, lat] = f.geometry.coordinates;
    const coordinates = [round(lng), round(lat)];
    return '  ' + JSON.stringify({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
  });
  return `{"type": "FeatureCollection", "features": [\n${lines.join(',\n')}\n]}\n`;
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
