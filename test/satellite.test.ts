import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { basemap } from '../src/basemap.ts';
import {
  HIDDEN_ON_SATELLITE,
  ROAD_OPACITY_ON_SATELLITE,
  SATELLITE_LAYER_ID,
  SATELLITE_SOURCE_ID,
  satelliteBeforeId,
  satelliteSource,
  savedSatellite,
  saveSatellite,
  setSatellite,
} from '../src/satellite.ts';

/** Just enough of a MapLibre map to watch what setSatellite does to it. */
function fakeMap(layerIds = basemap(new URL('https://example.test/map/'), false, []).layers.map((l) => l.id)) {
  const layers = [...layerIds];
  const sources = new Set<string>();
  const layout = new Map<string, unknown>();
  const paint = new Map<string, unknown>();
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const map = {
    layers,
    sources,
    layout,
    paint,
    getPitch: () => 0,
    getStyle: () => ({ layers: layers.map((id) => ({ id })) }),
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getSource: (id: string) => (sources.has(id) ? { id } : undefined),
    addSource: (id: string) => sources.add(id),
    removeSource: (id: string) => sources.delete(id),
    addLayer: (layer: { id: string }, before?: string) => {
      layers.splice(before ? layers.indexOf(before) : layers.length, 0, layer.id);
    },
    removeLayer: (id: string) => layers.splice(layers.indexOf(id), 1),
    setLayoutProperty: (id: string, name: string, value: unknown) => layout.set(`${id}.${name}`, value),
    setPaintProperty: (id: string, name: string, value: unknown) => paint.set(`${id}.${name}`, value),
    on: (type: string, listener: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    off: (type: string, listener: (event: unknown) => void) => listeners.get(type)?.delete(listener),
    fire: (type: string, event: unknown) => [...(listeners.get(type) ?? [])].forEach((listener) => listener(event)),
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
  return map;
}

const asMap = (map: ReturnType<typeof fakeMap>) => map as unknown as MapLibreMap;

test('turning satellite on puts the photos under everything but the background', () => {
  const map = fakeMap();
  setSatellite(asMap(map), true, false, () => assert.fail('should not fail'));
  assert.ok(map.sources.has(SATELLITE_SOURCE_ID));
  assert.equal(map.layers.indexOf(SATELLITE_LAYER_ID), 1);
  // Roads, the outline, the dimmed outside and every label are drawn above it.
  for (const id of ['road', 'outside-campus', 'campus-outline', 'building-names', 'gate-names']) {
    assert.ok(map.layers.indexOf(id) > 1, id);
  }
  for (const id of HIDDEN_ON_SATELLITE) assert.equal(map.layout.get(`${id}.visibility`), 'none');
  for (const [id, opacity] of Object.entries(ROAD_OPACITY_ON_SATELLITE)) assert.equal(map.paint.get(`${id}.line-opacity`), opacity);
});

test('turning it off puts our map back as it was', () => {
  const map = fakeMap();
  const before = [...map.layers];
  setSatellite(asMap(map), true, false, () => {});
  setSatellite(asMap(map), false, false, () => {});
  assert.deepEqual(map.layers, before);
  assert.equal(map.sources.size, 0);
  for (const id of HIDDEN_ON_SATELLITE) assert.equal(map.layout.get(`${id}.visibility`), 'visible');
  for (const id of Object.keys(ROAD_OPACITY_ON_SATELLITE)) assert.equal(map.paint.get(`${id}.line-opacity`), 1);
  assert.equal(map.listenerCount(), 0);
});

test('switching theme with satellite on only changes its brightness', () => {
  const map = fakeMap();
  setSatellite(asMap(map), true, false, () => {});
  setSatellite(asMap(map), true, true, () => {});
  assert.equal(map.layers.filter((id) => id === SATELLITE_LAYER_ID).length, 1);
  assert.equal(map.paint.get(`${SATELLITE_LAYER_ID}.raster-brightness-max`), 0.75);
});

test('if no photo loads, it goes back to our map and says so once', () => {
  const map = fakeMap();
  const before = [...map.layers];
  let failures = 0;
  setSatellite(asMap(map), true, false, () => failures++);
  map.fire('error', { sourceId: 'campus' }); // other sources' errors are not ours
  assert.equal(failures, 0);
  map.fire('error', { sourceId: SATELLITE_SOURCE_ID });
  map.fire('error', { sourceId: SATELLITE_SOURCE_ID });
  assert.equal(failures, 1);
  assert.deepEqual(map.layers, before);
  assert.equal(map.sources.size, 0);
  assert.equal(map.listenerCount(), 0);
});

test('a bad tile after the photos have loaded is ignored', () => {
  const map = fakeMap();
  let failures = 0;
  setSatellite(asMap(map), true, false, () => failures++);
  map.fire('sourcedata', { sourceId: SATELLITE_SOURCE_ID, tile: {} });
  map.fire('error', { sourceId: SATELLITE_SOURCE_ID });
  assert.equal(failures, 0);
  assert.ok(map.layers.includes(SATELLITE_LAYER_ID));
});

test('the photos go under the first layer after the background, also on the fallback map', () => {
  assert.equal(satelliteBeforeId(['land', 'landcover', 'road']), 'landcover');
  assert.equal(satelliteBeforeId(['background', 'places']), 'places');
  assert.equal(satelliteBeforeId(['places']), 'places');
});

test('the choice is remembered, and blocked storage means our map', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
  assert.equal(savedSatellite(storage), false);
  saveSatellite(storage, true);
  assert.equal(savedSatellite(storage), true);
  saveSatellite(storage, false);
  assert.equal(savedSatellite(storage), false);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(savedSatellite(blocked), false);
  assert.doesNotThrow(() => saveSatellite(blocked, true));
  assert.equal(savedSatellite(undefined), false);
});

test('the imagery credits its source, and nothing loads it until satellite is on', () => {
  // No key: Sentinel-2 cloudless, which needs EOX and Copernicus credited.
  const free = satelliteSource();
  assert.match(free.tiles![0]!, /^https:\/\/tiles\.maps\.eox\.at\/.*\{z\}\/\{y\}\/\{x\}\.jpg$/);
  assert.match(free.attribution!, /EOxCloudless \d{4}.*EOX IT Services GmbH.*Copernicus Sentinel data \d{4}/);
  // A key switches to Esri, credited as Esri's service asks.
  const esri = satelliteSource('a key/with+odd=chars');
  assert.match(esri.tiles![0]!, /^https:\/\/ibasemaps-api\.arcgis\.com\/.*\?token=a%20key%2Fwith%2Bodd%3Dchars$/);
  assert.match(esri.attribution!, /Esri.*Vantor.*Earthstar Geographics/);
  assert.deepEqual(satelliteSource(''), free);
  // Our own style never mentions the imagery server; only setSatellite adds it.
  const style = JSON.stringify(basemap(new URL('https://example.test/map/'), false, []));
  assert.doesNotMatch(style, /arcgis|eox/);
  const print = readFileSync(new URL('../src/print.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(print, /satellite/i);
});

test('satellite photos hide both building layers and restore only 3D on a tilted map', () => {
  const map = fakeMap();
  map.getPitch = () => 50;
  setSatellite(asMap(map), true, false, () => {});
  assert.equal(map.layout.get('buildings.visibility'), 'none');
  assert.equal(map.layout.get('buildings-3d.visibility'), 'none');
  setSatellite(asMap(map), false, false, () => {});
  assert.equal(map.layout.get('buildings.visibility'), 'none');
  assert.equal(map.layout.get('buildings-3d.visibility'), 'visible');
});
