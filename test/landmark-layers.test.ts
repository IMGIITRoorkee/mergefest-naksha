import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import type { FeatureCollection } from 'geojson';
import {
  Color, createExpression, featureFilter, v8, type BackgroundLayerSpecification, type Feature,
  type FillExtrusionLayerSpecification, type FillLayerSpecification,
} from '@maplibre/maplibre-gl-style-spec';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { basemap } from '../src/basemap.ts';
import { LANDMARKS } from '../scripts/landmarks.ts';
import { MODELS_FILE, OUTLINES_FILE, geojsonText, markLandmarks, readOutlines } from '../scripts/update-landmarks.ts';
import {
  FOOTPRINT_LAYER, LANDMARK_LAYER_IDS, LANDMARK_OSM_IDS, LANDMARK_SOURCE, MODEL_LAYER, MODEL_ZOOM, NOT_MODELLED,
  fetchLandmarkModels, parseLandmarkModels, showLandmarkModels, type Piece,
} from '../src/landmark-layers.ts';

const saved = JSON.parse(readFileSync(MODELS_FILE, 'utf8')) as FeatureCollection;
const savedPieces = parseLandmarkModels(saved);

// A stand-in for the map: records what the models code does, and lets a test fire `idle` and `error`.
function fakeMap() {
  const handlers = new Map<string, Set<(event: object) => void>>();
  const source = { data: undefined as FeatureCollection | undefined, setData: async (data: FeatureCollection) => { source.data = data; } };
  const map = {
    source: source as object | undefined,
    zoomRanges: [] as [string, number, number][],
    on: (type: string, fn: (event: object) => void) => { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type)!.add(fn); },
    off: (type: string, fn: (event: object) => void) => handlers.get(type)?.delete(fn),
    once: (type: string, fn: (event: object) => void) => {
      const once = (event: object) => { map.off(type, once); fn(event); };
      map.on(type, once);
    },
    fire: (type: string, event: object = {}) => [...handlers.get(type) ?? []].forEach((fn) => fn(event)),
    listeners: (type: string) => handlers.get(type)?.size ?? 0,
    getSource: (id: string) => (id === LANDMARK_SOURCE ? map.source : undefined),
    getLayer: (id: string) => (id === FOOTPRINT_LAYER ? {} : undefined),
    opacities: [] as [string, string, number][],
    setPaintProperty: (id: string, name: string, value: number) => map.opacities.push([id, name, value]),
    setLayerZoomRange: (id: string, min: number, max: number) => map.zoomRanges.push([id, min, max]),
  };
  return { map, source, maplibre: map as unknown as MapLibreMap };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function respond(body: unknown, status = 200): typeof fetch {
  return async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

function quietWarnings(t: TestContext) {
  return t.mock.method(console, 'warn', () => {});
}

test('the models file is fetched and checked, and gives a piece for every listed building', async () => {
  let asked: string | undefined;
  const pieces = await fetchLandmarkModels('/assets/landmark-models-abc.json', async (url) => {
    asked = String(url);
    return new Response(JSON.stringify(saved));
  });
  assert.equal(asked, '/assets/landmark-models-abc.json');
  assert.deepEqual(pieces, saved.features);
  assert.deepEqual([...new Set(savedPieces.map((piece) => piece.properties.osm))].sort(), [...LANDMARK_OSM_IDS].sort());
});

test('a models file that fails to load or is wrong leaves the landmarks as plain blocks, with a warning', async (t) => {
  const warn = quietWarnings(t);
  const [first] = savedPieces as [Piece];
  const withPiece = (change: (piece: Piece) => object) => ({ ...saved, features: [...saved.features, change(structuredClone(first))] });
  const cases: [string, typeof fetch, RegExp][] = [
    ['not found', respond('Not found', 404), /answered 404/],
    ['offline', async () => { throw new TypeError('Failed to fetch'); }, /Failed to fetch/],
    ['not JSON', respond('<!doctype html>'), /JSON/],
    ['not GeoJSON', respond({ pieces: [] }), /not a GeoJSON FeatureCollection/],
    ['a building left out', respond({ ...saved, features: saved.features.filter((f) => f.properties!.osm !== LANDMARK_OSM_IDS[0]) }), /no pieces for/],
    ['an unlisted building', respond(withPiece((p) => ({ ...p, properties: { ...p.properties, osm: 'way/1' } }))), /way\/1, which is not a listed landmark/],
    ['a piece upside down', respond(withPiece((p) => ({ ...p, properties: { ...p.properties, base: 5, height: 2 } }))), /bad height/],
    ['an unknown tone', respond(withPiece((p) => ({ ...p, properties: { ...p.properties, tone: 'gold' } }))), /unknown tone gold/],
    ['a broken polygon', respond(withPiece((p) => ({ ...p, geometry: { type: 'Polygon', coordinates: [[[77.9, 29.8]]] } }))), /not a polygon/],
  ];
  for (const [name, request, message] of cases) {
    warn.mock.resetCalls();
    assert.equal(await fetchLandmarkModels('models.json', request), undefined, name);
    assert.equal(warn.mock.callCount(), 1, name);
    assert.match(String(warn.mock.calls[0]!.arguments[0]), message, name);
  }
});

test('the plain blocks give way at zoom 16 only after the map has drawn the models', async () => {
  const { map, source, maplibre } = fakeMap();
  const shown = showLandmarkModels(maplibre, savedPieces);
  await tick();
  const features = source.data!.features;
  assert.deepEqual(features, savedPieces);
  assert.deepEqual(map.opacities, []);
  assert.deepEqual(map.zoomRanges, [], 'until the map is idle, the reloading tiles may still lack the models');
  map.fire('idle');
  assert.equal(await shown, true);
  assert.deepEqual(map.zoomRanges, [[FOOTPRINT_LAYER, 0, MODEL_ZOOM]]);
  assert.deepEqual(map.opacities, [[MODEL_LAYER, 'fill-extrusion-opacity', 1]]);
  assert.equal(map.listeners('error'), 0);
  assert.equal(map.listeners('idle'), 0);
});

test('the plain blocks stay at every zoom if the models fail to draw or the style changes meanwhile', async () => {
  {
    const { map, maplibre } = fakeMap();
    const shown = showLandmarkModels(maplibre, savedPieces);
    await tick();
    map.fire('error', { sourceId: 'openmaptiles' }); // another source's trouble doesn't matter
    map.fire('error', { sourceId: LANDMARK_SOURCE });
    map.fire('idle');
    assert.equal(await shown, false);
    assert.deepEqual(map.zoomRanges, []);
    assert.deepEqual(map.opacities, []);
    assert.equal(map.listeners('error'), 0);
  }
  {
    const { map, maplibre } = fakeMap();
    const shown = showLandmarkModels(maplibre, savedPieces);
    await tick();
    map.source = { setData: async () => {} }; // a new style, which starts from the plain blocks again
    map.fire('idle');
    assert.equal(await shown, false);
    assert.deepEqual(map.zoomRanges, []);
    assert.deepEqual(map.opacities, []);
  }
  {
    const { map, maplibre } = fakeMap();
    map.source = undefined; // the offline fallback style has no landmarks
    assert.equal(await showLandmarkModels(maplibre, savedPieces), false);
    assert.deepEqual(map.zoomRanges, []);
  }
});

test('the saved outlines mark exactly the listed buildings with a model, and the map hides only those', () => {
  assert.equal(readFileSync(OUTLINES_FILE, 'utf8'), geojsonText(markLandmarks(readOutlines(), LANDMARKS, savedPieces)),
    'run npm run update-landmarks -- --offline');
  assert.deepEqual([...LANDMARK_OSM_IDS].sort(), LANDMARKS.map((landmark) => landmark.osm).sort());
  const [first, ...others] = LANDMARKS as [typeof LANDMARKS[0], ...typeof LANDMARKS];
  const markOf = (outlines: FeatureCollection) => outlines.features.find((f) => f.properties!.osm === first.osm)!.properties!.landmark;
  assert.equal(markOf(markLandmarks(readOutlines(), others, savedPieces)), undefined, 'a building taken off the list loses its mark');
  const withoutModel = savedPieces.filter((piece) => piece.properties.osm !== first.osm);
  assert.equal(markOf(markLandmarks(readOutlines(), LANDMARKS, withoutModel)), undefined, 'so does a building left without a model');
});

test('other building layers can find the landmark layers and leave out the buildings they draw (#144)', () => {
  for (const dark of [false, true]) {
    const style = basemap(new URL('https://example.org/map/'), dark, []);
    const drawing = style.layers.filter((layer) => layer.type === 'fill-extrusion' && layer.id !== 'buildings-3d').map((layer) => layer.id);
    assert.deepEqual(drawing, [...LANDMARK_LAYER_IDS], 'every layer that draws the landmarks, in style order');
  }
  assert.deepEqual(LANDMARK_LAYER_IDS, [FOOTPRINT_LAYER, MODEL_LAYER]);

  // Each id has a model to show, and nothing else is hidden.
  const modelled = new Set(savedPieces.map((piece) => piece.properties.osm));
  assert.ok(LANDMARK_OSM_IDS.length > 0 && LANDMARK_OSM_IDS.every((osm) => modelled.has(osm)));
  assert.deepEqual([...modelled].sort(), [...LANDMARK_OSM_IDS].sort());
  const keep = featureFilter(NOT_MODELLED, 'buildings').filter;
  const building = (osm: string) => ({ type: 'Polygon' as const, properties: { osm, kind: 'building' }, geometry: [] });
  for (const osm of LANDMARK_OSM_IDS) assert.equal(keep({ zoom: 17 }, building(osm)), false, osm);
  assert.equal(keep({ zoom: 17 }, building('way/1222039194')), true, 'a building:part used for a model is not a building');
  assert.equal(keep({ zoom: 17 }, building('way/1')), true);

  // Another module can't change what the landmark layers rely on.
  assert.ok(Object.isFrozen(LANDMARK_OSM_IDS) && Object.isFrozen(LANDMARK_LAYER_IDS));
  assert.throws(() => (LANDMARK_OSM_IDS as string[]).push('way/1'), TypeError);
});

// A roof's colour as MapLibre draws it (fill_extrusion.vertex.glsl, for a face pointing straight up),
// in 0–255 sRGB, under a white light.
function roofColour(colour: Color, light: { position: number[]; intensity: number }): number[] {
  const { r, g, b } = colour;
  const value = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const facing = Math.min(1, Math.max(0, light.position[0]! * Math.cos((light.position[2]! * Math.PI) / 180)));
  const directional = (1 - light.intensity) + (Math.max(1 - value + light.intensity, 1) - (1 - light.intensity)) * facing;
  return [r, g, b].map((channel) => Math.round(255 * Math.min(1, (channel + 0.03) * directional)));
}

// WCAG's contrast ratio between two 0–255 sRGB colours.
function contrast(a: number[], b: number[]): number {
  const luminance = (rgb: number[]) => {
    const [r, g, bl] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

test('seen from straight above, every landmark roof stands out from the ground like a plain building does', () => {
  // Without a tilt the map uses the style's light, which is MapLibre's default.
  const defaultLight = { position: v8.light.position.default as number[], intensity: v8.light.intensity.default as number };
  const rgb = (colour: Color) => [colour.r, colour.g, colour.b].map((v) => Math.round(v * 255));
  // The formula gives what was measured on screen for the old light-mode white, #f2efe8, at zoom 16.5.
  assert.deepEqual(roofColour(Color.parse('#f2efe8')!, defaultLight), [249, 246, 239]);

  const tones = new Set(['white', ...savedPieces.map((piece) => piece.properties.tone)]);
  for (const dark of [false, true]) {
    const style = basemap(new URL('https://example.org/map/'), dark, []);
    assert.equal(style.light, undefined, 'the flat map keeps the default light');
    const layer = (id: string) => style.layers.find((l) => l.id === id)!;
    const ground = rgb(Color.parse((layer('land') as BackgroundLayerSpecification).paint!['background-color'] as string)!);
    const fill = createExpression((layer('buildings') as FillLayerSpecification).paint!['fill-color'], 'fill-color', v8.paint_fill['fill-color'] as Parameters<typeof createExpression>[2]);
    if (fill.result !== 'success') throw new Error(JSON.stringify(fill.value));
    const plain = rgb(fill.value.evaluate({ zoom: 17 }, { type: 'Polygon', properties: {} } as unknown as Feature));
    const paint = (layer(MODEL_LAYER) as FillExtrusionLayerSpecification).paint!['fill-extrusion-color'];
    const spec = v8['paint_fill-extrusion']['fill-extrusion-color'] as Parameters<typeof createExpression>[2];
    const colour = createExpression(paint, 'fill-extrusion-color', spec, { selectedBuildings: [] });
    if (colour.result !== 'success') throw new Error(JSON.stringify(colour.value));
    // Plain buildings are about 1.27 in light mode, and the old white roof was 1.03, nearly invisible.
    const enough = 1.2;
    assert.ok(contrast(plain, ground) >= enough, 'plain buildings themselves pass');
    for (const tone of tones) {
      const piece = { type: 'Polygon', properties: { tone, osm: 'way/1' } } as Feature;
      const roof = roofColour(colour.value.evaluate({ zoom: 17, globalState: { selectedBuildings: [] } }, piece), defaultLight);
      const ratio = contrast(roof, ground);
      assert.ok(ratio >= enough, `${dark ? 'dark' : 'light'} ${tone} roof rgb(${roof.join(',')}) on rgb(${ground.join(',')}) is only ${ratio.toFixed(2)}:1`);
    }
  }
});

test('the map fetches the models file instead of bundling it', () => {
  for (const file of readdirSync(new URL('../src/', import.meta.url), { recursive: true }).map(String)) {
    if (!file.endsWith('.ts')) continue;
    const code = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [, query] of code.matchAll(/landmark-models\.json(\?\w+)?['"]/g)) {
      assert.equal(query, '?url', `${file} must import the models file with ?url`);
    }
  }
});
