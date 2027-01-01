import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { WalkRouteResult } from './walk-route.ts';

const SOURCE = 'walking-route';
const LAYERS = ['walking-route-casing', 'walking-route-line', 'walking-route-connectors'];

function routeFeatures(result: Extract<WalkRouteResult, { ok: true }>): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (result.coordinates.length > 1) {
    features.push({
      type: 'Feature',
      properties: { kind: 'route' },
      geometry: { type: 'LineString', coordinates: result.coordinates },
    });
  }
  for (const coordinates of [result.connectors.start, result.connectors.finish]) {
    if (coordinates.length > 1) {
      features.push({
        type: 'Feature',
        properties: { kind: 'connector' },
        geometry: { type: 'LineString', coordinates },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Adds or updates the route layers below place dots after a style is ready. */
export function drawWalkRoute(map: MapLibreMap, result: WalkRouteResult | undefined, dark: boolean): void {
  if (!map.getLayer('places')) return;
  const data = result?.ok ? routeFeatures(result) : { type: 'FeatureCollection' as const, features: [] };
  const ink = dark ? '#7dd3fc' : '#075985';
  const casing = dark ? '#10212c' : '#ffffff';
  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (source) {
    source.setData(data);
    map.setPaintProperty('walking-route-casing', 'line-color', casing);
    map.setPaintProperty('walking-route-line', 'line-color', ink);
    map.setPaintProperty('walking-route-connectors', 'line-color', ink);
    return;
  }
  map.addSource(SOURCE, { type: 'geojson', data, tolerance: 0 });
  map.addLayer({
    id: LAYERS[0]!, type: 'line', source: SOURCE, filter: ['==', ['get', 'kind'], 'route'],
    paint: { 'line-color': casing, 'line-width': 8, 'line-opacity': 0.95 },
  }, 'places');
  map.addLayer({
    id: LAYERS[1]!, type: 'line', source: SOURCE, filter: ['==', ['get', 'kind'], 'route'],
    paint: { 'line-color': ink, 'line-width': 4, 'line-opacity': 1 },
  }, 'places');
  map.addLayer({
    id: LAYERS[2]!, type: 'line', source: SOURCE, filter: ['==', ['get', 'kind'], 'connector'],
    paint: { 'line-color': ink, 'line-width': 3, 'line-dasharray': [2, 1] },
  }, 'places');
}

/** Removes the route source and every layer that refers to it. */
export function clearWalkRoute(map: MapLibreMap): void {
  for (const layer of LAYERS) if (map.getLayer(layer)) map.removeLayer(layer);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
