import type { Map as MapLibreMap } from 'maplibre-gl';
import { distanceMeters, distanceToCampusBoundary, isInsideCampus, type LngLat } from './campus.ts';
import { poiNames, POI_RADIUS_METRES } from './place-filter.ts';
import type { Place } from './places.ts';

export interface MapResult {
  name: string;
  osm: string;
  otherWays?: string[];
  kind: 'Road' | 'Path' | 'Gate' | 'Landmark';
  geometry: { type: 'Point'; coordinates: LngLat } | { type: 'MultiLineString'; coordinates: LngLat[][] };
}

function onCampus(point: LngLat): boolean {
  return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
    && (isInsideCampus(point) || distanceToCampusBoundary(point) < 0.01);
}

function validResult(value: unknown): value is MapResult {
  if (!value || typeof value !== 'object') return false;
  const { name, osm, otherWays, geometry, kind } = value as MapResult;
  if (typeof name !== 'string' || !name.trim() || /^gate$/i.test(name.trim()) || typeof osm !== 'string') return false;
  if (geometry?.type === 'Point') {
    return (kind === 'Landmark' || kind === 'Gate') && /^node\/[1-9]\d*$/.test(osm)
      && !otherWays && onCampus(geometry.coordinates);
  }
  return (kind === 'Road' || kind === 'Path') && geometry?.type === 'MultiLineString'
    && (otherWays === undefined || Array.isArray(otherWays))
    && [osm, ...otherWays ?? []].every(id => typeof id === 'string' && /^way\/[1-9]\d*$/.test(id))
    && Array.isArray(geometry.coordinates) && geometry.coordinates.length > 0
    && geometry.coordinates.every(line => Array.isArray(line) && line.length >= 2 && line.every(onCampus));
}

export function parseMapSearch(value: unknown): MapResult[] {
  if (!Array.isArray(value) || !value.every(validResult)) throw new Error('Invalid map search index');
  const refs = value.flatMap(row => [row.osm, ...row.otherWays ?? []]);
  if (new Set(refs).size !== refs.length) throw new Error('Duplicate map search reference');
  return value;
}

export function unlistedResults(rows: MapResult[], places: readonly Place[]): MapResult[] {
  const listed = new Set(places.flatMap(({ properties }) => [properties.osm, ...properties.buildings ?? []]));
  return rows.filter(({ osm, otherWays, name, geometry }) => {
    if (listed.has(osm) || otherWays?.some(id => listed.has(id))) return false;
    if (geometry.type !== 'Point') return true;
    return !places.some(place => distanceMeters(place.geometry.coordinates, geometry.coordinates) <= POI_RADIUS_METRES
      && poiNames(place.properties).includes(name.toLowerCase()));
  });
}

export function highlightResult(map: MapLibreMap, { geometry }: MapResult): () => void {
  const id = 'map-search-highlight';
  function show() {
    if (map.getSource(id)) return;
    map.addSource(id, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry } });
    if (geometry.type === 'Point') {
      map.addLayer({ id, source: id, type: 'circle', paint: {
        'circle-radius': 8, 'circle-color': '#006adc', 'circle-stroke-width': 3, 'circle-stroke-color': '#fff',
      } }, 'places');
    } else {
      for (const [layer, width, color] of [[id + '-edge', 9, '#fff'], [id, 5, '#006adc']] as const) {
        map.addLayer({ id: layer, source: id, type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-width': width, 'line-color': color } }, 'places');
      }
    }
  }
  if (map.getSource('places')) show();
  map.on('style.load', show);
  return () => {
    map.off('style.load', show);
    for (const layer of [id, id + '-edge']) if (map.getLayer(layer)) map.removeLayer(layer);
    if (map.getSource(id)) map.removeSource(id);
  };
}
