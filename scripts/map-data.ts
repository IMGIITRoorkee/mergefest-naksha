import type { Feature } from 'geojson';
import { TILE_BOUNDS } from '../src/campus.ts';
import { isMappedBuilding, type MappedBuilding } from '../src/buildings.ts';
import { classifyBuildings, osmRef, type Classified } from './classify-buildings.ts';
import { pitchSurface } from './sports-fields.ts';

const paths = new Set(['footway', 'pedestrian', 'steps', 'path', 'cycleway', 'bridleway', 'corridor']);
const major = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);

function layerFor(type: string, tags: Record<string, string>) {
  if (type === 'Point' && ['gate', 'lift_gate', 'swing_gate', 'kissing_gate'].includes(tags.barrier ?? '')) {
    return ['gate', 'gate'] as const;
  }
  if (type === 'Point' && tags.name && (
    tags.building || tags.shop || tags.tourism === 'hostel' || tags.office === 'educational_institution' ||
    ['cafe', 'restaurant', 'fast_food', 'bank', 'parking', 'library', 'hospital'].includes(tags.amenity ?? '')
  )) return ['poi', 'poi'] as const;
  if (type === 'LineString' && tags.highway && tags.area !== 'yes') {
    const road = tags.highway;
    if (paths.has(road)) return ['path', road] as const;
    if (major.has(road)) return ['road', 'major'] as const;
    if (['service', 'track'].includes(road)) return ['road', 'service'] as const;
    if (!['construction', 'proposed', 'abandoned'].includes(road)) return ['road', 'street'] as const;
  }
  if (type !== 'MultiPolygon' && type !== 'Polygon') return;
  if (tags.building && tags.building !== 'no') return ['building', 'building'] as const;
  if (tags.amenity === 'hospital') return ['landcover', 'hospital'] as const;
  if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.leisure === 'swimming_pool') {
    return ['landcover', 'water'] as const;
  }
  if (tags.amenity === 'parking' || tags.highway === 'pedestrian') return ['landcover', 'parking'] as const;
  if (tags.leisure === 'pitch') {
    // Coloured by surface; a pitch without a known one stays the plain pitch green.
    const surface = pitchSurface(tags.surface);
    return ['landcover', surface ? `pitch-${surface}` : 'pitch'] as const;
  }
  if (
    ['grass', 'meadow', 'forest', 'recreation_ground', 'village_green', 'farmland'].includes(tags.landuse ?? '') ||
    ['park', 'garden', 'playground', 'stadium'].includes(tags.leisure ?? '') ||
    ['wood', 'scrub', 'grassland'].includes(tags.natural ?? '')
  ) return ['landcover', 'green'] as const;
}

export function toTileFeature(feature: Feature) {
  const { geometry, properties: tags } = feature;
  if (!tags) return;
  const result = layerFor(geometry.type, tags);
  if (!result) return;
  const [layer, kind] = result;
  const name = tags.building === 'house' || tags.access === 'private' ? undefined : tags['name:en'] || tags.name;
  const osm = osmRef(feature);
  return {
    type: 'Feature',
    tippecanoe: { layer },
    geometry,
    properties: { kind, osm, name: typeof name === 'string' ? name : undefined },
  };
}

/**
 * Everything the tiles hold. Adds each building's use.
 * Matches doors to outline vertices here, before tiling rounds coordinates and cuts buildings apart.
 */
export function toTileFeatures(
  data: Feature[],
  uses: Map<string, Classified> = classifyBuildings(data, []),
) {
  const features = data.map(toTileFeature).filter((f) => f !== undefined).map((f) =>
    f.properties.kind === 'building'
      ? { ...f, properties: { ...f.properties, use: uses.get(f.properties.osm)!.use } }
      : f,
  );
  const doors = new Map<string, Feature[]>();
  for (const node of data) {
    const tags = node.properties;
    if (node.geometry.type !== 'Point' || !tags?.entrance || tags.entrance === 'no') continue;
    const key = node.geometry.coordinates.join(',');
    const atPoint = doors.get(key);
    if (atPoint) atPoint.push(node);
    else doors.set(key, [node]);
  }

  const entrances = [];
  for (const { geometry, properties } of features) {
    if (properties.kind !== 'building') continue;
    const rings = geometry.type === 'MultiPolygon' ? geometry.coordinates.flat()
      : geometry.type === 'Polygon' ? geometry.coordinates : [];
    const seen = new Set<string>();
    for (const point of rings.flat()) {
      const atPoint = doors.get(point.join(','));
      if (!atPoint) continue;
      for (const door of atPoint) {
        if (!door.properties) continue;
        const tags = door.properties;
        const osm = `node/${tags['@id']}`;
        if (seen.has(osm)) continue;
        seen.add(osm);
        entrances.push({
          type: 'Feature',
          tippecanoe: { layer: 'entrance' },
          geometry: door.geometry,
          properties: {
            osm, building: properties.osm,
            entrance: tags.entrance, access: tags.access, wheelchair: tags.wheelchair,
          },
        });
      }
    }
  }
  return [...features, ...entrances];
}

export function buildingIndex(features: ReturnType<typeof toTileFeatures>): MappedBuilding[] {
  const buildings: MappedBuilding[] = [];
  for (const { properties, geometry } of features) {
    if (!('kind' in properties) || properties.kind !== 'building') continue;
    const building = { osm: properties.osm, name: properties.name, geometry };
    if (isMappedBuilding(building)) buildings.push(building);
  }
  return buildings;
}

export function* tilePaths() {
  const [west, south, east, north] = TILE_BOUNDS;
  for (let z = 14; z <= 17; z++) {
    const n = 2 ** z;
    const column = (lng: number) => Math.floor((lng + 180) / 360 * n);
    const row = (lat: number) => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * n / 2);
    for (let x = column(west); x <= column(east); x++) {
      for (let y = row(north); y <= row(south); y++) yield `${z}/${x}/${y}.pbf`;
    }
  }
}
