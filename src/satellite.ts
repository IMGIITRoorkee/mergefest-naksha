import type { ErrorEvent, Map as MapLibreMap, MapSourceDataEvent, RasterLayerSpecification, RasterSourceSpecification } from 'maplibre-gl';

// Satellite photos under our labels. Esri World Imagery is sharp over campus
// at zoom 17 to 18 and may be shown on a public site with its attribution;
// see the comparison in the PR for #149.
export const SATELLITE_SOURCE_ID = 'satellite';
export const SATELLITE_LAYER_ID = 'satellite';

export const SATELLITE_SOURCE: RasterSourceSpecification = {
  type: 'raster',
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
  tileSize: 256,
  // Esri has campus up to 18; past that MapLibre scales those tiles up.
  maxzoom: 18,
  attribution: 'Imagery © <a href="https://www.esri.com/">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community',
};

/**
 * Our map's fills that would cover the photo. Roads, paths, the campus outline,
 * the dimmed area outside campus, labels and place dots stay on top of it.
 */
export const HIDDEN_ON_SATELLITE = ['landcover', 'buildings'] as const;

/** Roads stay as a see-through guide, so the real roads in the photo show. */
export const ROAD_OPACITY_ON_SATELLITE: Record<string, number> = { 'road-casing': 0.35, road: 0.55 };

export function satelliteLayer(dark: boolean): RasterLayerSpecification {
  return {
    id: SATELLITE_LAYER_ID,
    type: 'raster',
    source: SATELLITE_SOURCE_ID,
    // Slightly darker at night, so light labels and dots still stand out.
    paint: { 'raster-brightness-max': dark ? 0.75 : 1, 'raster-fade-duration': 150 },
  };
}

const STORAGE_KEY = 'basemap';

/** localStorage, or undefined where even reading it throws (blocked storage). */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Whether satellite was on at the last visit. Off when storage is blocked. */
export function savedSatellite(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(STORAGE_KEY) === 'satellite';
  } catch {
    return false;
  }
}

export function saveSatellite(storage: Pick<Storage, 'setItem'> | undefined, on: boolean): void {
  try {
    storage?.setItem(STORAGE_KEY, on ? 'satellite' : 'map');
  } catch {
    // Storage can be blocked; the switch still works for this visit.
  }
}

/** The layer to put the photo under: the first one drawn after the background. */
export function satelliteBeforeId(layerIds: readonly string[]): string | undefined {
  return layerIds[0] === 'land' || layerIds[0] === 'background' ? layerIds[1] : layerIds[0];
}

const stopWatching = new WeakMap<MapLibreMap, () => void>();

/**
 * Shows or hides the photos on [map]. Nothing is requested from the imagery
 * server until this is first called with [on]. [onFail] runs once if no tile
 * loads, e.g. offline or when the server is down; the photos are removed first.
 */
export function setSatellite(map: MapLibreMap, on: boolean, dark: boolean, onFail: () => void): void {
  const layerIds = map.getStyle().layers.map((layer) => layer.id);
  for (const id of HIDDEN_ON_SATELLITE) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  }
  for (const [id, opacity] of Object.entries(ROAD_OPACITY_ON_SATELLITE)) {
    if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', on ? opacity : 1);
  }
  if (!on) {
    stopWatching.get(map)?.();
    if (map.getLayer(SATELLITE_LAYER_ID)) map.removeLayer(SATELLITE_LAYER_ID);
    if (map.getSource(SATELLITE_SOURCE_ID)) map.removeSource(SATELLITE_SOURCE_ID);
    return;
  }
  if (map.getLayer(SATELLITE_LAYER_ID)) {
    // Already showing (e.g. the theme changed): only the brightness changes.
    map.setPaintProperty(SATELLITE_LAYER_ID, 'raster-brightness-max', satelliteLayer(dark).paint!['raster-brightness-max']);
    return;
  }
  stopWatching.get(map)?.();
  map.addSource(SATELLITE_SOURCE_ID, SATELLITE_SOURCE);
  map.addLayer(satelliteLayer(dark), satelliteBeforeId(layerIds));

  // One bad tile at the edge is fine; failing before any tile loads is not.
  let loaded = false;
  const onData = (event: MapSourceDataEvent) => {
    if (event.sourceId === SATELLITE_SOURCE_ID && event.tile) loaded = true;
  };
  const onError = (event: ErrorEvent & { sourceId?: string }) => {
    if (event.sourceId !== SATELLITE_SOURCE_ID || loaded) return;
    stop();
    setSatellite(map, false, dark, onFail);
    onFail();
  };
  const stop = () => {
    map.off('sourcedata', onData);
    map.off('error', onError);
    stopWatching.delete(map);
  };
  map.on('sourcedata', onData);
  map.on('error', onError);
  stopWatching.set(map, stop);
}
