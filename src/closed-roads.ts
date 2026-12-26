import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { RoadClosure } from './closures.ts';

export function roadGeometry(road: RoadClosure) {
  return { type: 'MultiLineString' as const, coordinates: [road.line] };
}

export const CLOSED_ROAD_LAYERS = ['road-edge', 'road-dashes', 'road-ends'] as const;

/** Use the notice coordinates directly. Several notices can cover the same stretch. */
export function roadFeatures(roads: RoadClosure[], selected?: RoadClosure): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const [index, road] of roads.entries()) {
    const properties = { index, selected: road === selected };
    features.push({ type: 'Feature', properties, geometry: roadGeometry(road) });
    features.push({
      type: 'Feature', properties,
      geometry: { type: 'MultiPoint', coordinates: [road.line[0]!, road.line.at(-1)!] },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Resolve rendered closed-road features back to unique closures in deterministic order. */
export function roadsFromFeatures(
  features: ReadonlyArray<{ properties?: Record<string, unknown> | null }>,
  roads: readonly RoadClosure[],
): RoadClosure[] {
  const indices = new Set<number>();
  for (const feature of features) {
    const index = feature.properties?.index;
    if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < roads.length) {
      indices.add(index);
    }
  }
  return [...indices].sort((a, b) => a - b).map((index) => roads[index]!);
}

const source = 'closed-roads';

export function drawClosedRoads(map: MapLibreMap, roads: RoadClosure[], selected: RoadClosure | undefined, dark: boolean) {
  const existing = map.getSource<GeoJSONSource>(source);
  if (!existing && (!roads.length || !map.getLayer('places'))) return;
  const data = roadFeatures(roads, selected);
  const ink = dark ? '#ff9595' : '#b51b31';
  const edge = dark ? '#24161f' : '#ffffff';
  if (existing) {
    existing.setData(data);
    map.setPaintProperty('road-edge', 'line-color', edge);
    map.setPaintProperty('road-dashes', 'line-color', ink);
    map.setPaintProperty('road-ends', 'circle-color', ink);
    map.setPaintProperty('road-ends', 'circle-stroke-color', edge);
    return;
  }
  map.addSource(source, { type: 'geojson', data, tolerance: 0 });
  map.addLayer({
    id: 'road-edge', source, type: 'line',
    paint: { 'line-color': edge, 'line-width': ['case', ['get', 'selected'], 10, 7] },
  }, 'places');
  map.addLayer({
    id: 'road-dashes', source, type: 'line',
    paint: { 'line-color': ink, 'line-width': ['case', ['get', 'selected'], 6, 4], 'line-dasharray': [1.5, 1] },
  }, 'places');
  map.addLayer({
    id: 'road-ends', source, type: 'circle', filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-color': ink, 'circle-radius': ['case', ['get', 'selected'], 5, 4],
      'circle-stroke-width': 2, 'circle-stroke-color': edge,
    },
  }, 'places');
}
