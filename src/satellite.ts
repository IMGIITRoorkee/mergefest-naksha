import type { ErrorEvent, Map as MapLibreMap, MapSourceDataEvent, RasterLayerSpecification, RasterSourceSpecification } from 'maplibre-gl';
import { modeAt, setBuildingMode } from './building-mode.ts';

// Satellite photos under our labels. Two sources, compared in the PR for #149:
// - Sentinel-2 cloudless by EOX, free for non-commercial use under
//   CC BY-NC-SA 4.0 with no key, but 10 m pixels, so soft at zoom 17 to 18.
// - Esri World Imagery, sharp over campus, which a public site may only use
//   with an ArcGIS account. Set VITE_ESRI_KEY to an ArcGIS Location Platform
//   API key (restricted to the site's address) and the switch uses it.
export const SATELLITE_SOURCE_ID = 'satellite';
export const SATELLITE_LAYER_ID = 'satellite';

const SENTINEL_YEAR = 2024;

export function satelliteSource(esriKey?: string): RasterSourceSpecification {
  if (esriKey) {
    return {
      type: 'raster',
      tiles: [`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(esriKey)}`],
      tileSize: 256,
      // Campus is sharp up to 18; past that MapLibre scales those tiles up.
      maxzoom: 18,
      attribution: 'Imagery © <a href="https://www.esri.com/">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community',
    };
  }
  return {
    type: 'raster',
    tiles: [`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${SENTINEL_YEAR}_3857/default/g/{z}/{y}/{x}.jpg`],
    tileSize: 256,
    // Past 15 the tiles get no sharper, so they're scaled up instead of fetched.
    maxzoom: 15,
    attribution: `<a href="https://cloudless.eox.at">EOxCloudless ${SENTINEL_YEAR}</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${SENTINEL_YEAR})`,
  };
}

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
export function setSatellite(
  map: MapLibreMap,
  on: boolean,
  dark: boolean,
  onFail: () => void,
  source: RasterSourceSpecification = satelliteSource(),
): void {
  const layerIds = map.getStyle().layers.map((layer) => layer.id);
  for (const id of HIDDEN_ON_SATELLITE) {
    if (id === 'buildings' && map.getLayer('buildings-3d')) {
      setBuildingMode(map, on ? 'hidden' : modeAt(map.getPitch()));
    } else if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
    }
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
  map.addSource(SATELLITE_SOURCE_ID, source);
  map.addLayer(satelliteLayer(dark), satelliteBeforeId(layerIds));

  // One bad tile at the edge is fine; failing before any tile loads is not.
  let loaded = false;
  const onData = (event: MapSourceDataEvent) => {
    if (event.sourceId === SATELLITE_SOURCE_ID && event.tile) loaded = true;
  };
  const onError = (event: ErrorEvent & { sourceId?: string }) => {
    if (event.sourceId !== SATELLITE_SOURCE_ID || loaded) return;
    stop();
    setSatellite(map, false, dark, onFail, source);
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
