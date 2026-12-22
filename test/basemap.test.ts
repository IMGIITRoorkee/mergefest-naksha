import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { Feature, Geometry, LineString, Polygon } from 'geojson';
import { checkDimensions, checkMap } from '../scripts/check-map.ts';
import { tilePaths, toTileFeature } from '../scripts/map-data.ts';
import { basemap, campusTileUrls } from '../src/basemap.ts';
import { tileBounds } from '../src/building-highlight.ts';
import { initialPitch, setBuildingMode } from '../src/building-mode.ts';
import { CAMPUS_BOUNDARY, CAMPUS_CENTER, MAP_BOUNDS, TILE_BOUNDS } from '../src/campus.ts';
import { LANDMARK_SOURCE, MODEL_ZOOM, LANDMARK_OSM_IDS, NOT_MODELLED } from '../src/landmark-layers.ts';
import { LANDMARKS } from '../scripts/landmarks.ts';

function feature(geometry: Geometry, tags: Record<string, string>) {
  return toTileFeature({ type: 'Feature', geometry, properties: { '@type': 'way', '@id': 42, ...tags } });
}

test('keeps footpaths, steps, gates and road hierarchy in separate styles', () => {
  const way = { type: 'LineString' as const, coordinates: [[77.89, 29.86], [77.89, 29.87]] };
  for (const highway of ['footway', 'path', 'pedestrian', 'steps']) {
    const path = feature(way, { highway })!;
    assert.equal(path.tippecanoe.layer, 'path');
    assert.equal(path.properties.kind, highway);
  }
  assert.equal(feature(way, { highway: 'primary' })?.properties.kind, 'major');
  assert.equal(feature(way, { highway: 'service' })?.properties.kind, 'service');
  assert.equal(feature(way, { highway: 'construction' }), undefined);
  const gate = feature({ type: 'Point', coordinates: CAMPUS_CENTER }, { '@type': 'node', barrier: 'gate' });
  assert.equal(gate?.tippecanoe.layer, 'gate');
  assert.equal(gate?.properties.osm, 'node/42');
});

test('retains building outlines, names and OSM references without duplicating closed ways', () => {
  const ring = [[77.89, 29.86], [77.89, 29.87], [77.90, 29.87], [77.89, 29.86]];
  const tags = { building: 'yes', name: 'पुस्तकालय', 'name:en': 'Library', '@type': 'relation' };
  const geometry = { type: 'MultiPolygon' as const, coordinates: [[ring]] };
  const result = feature(geometry, tags)!;
  assert.equal(result.tippecanoe.layer, 'building');
  assert.deepEqual(result.geometry, geometry);
  assert.equal(result.properties.kind, 'building');
  assert.equal(result.properties.name, 'Library');
  assert.equal(result.properties.osm, 'relation/42');
  assert.equal(feature({ type: 'LineString', coordinates: ring }, tags), undefined);
  assert.equal(feature(geometry, { building: 'yes', name: 'Library' })?.properties.name, 'Library');
  assert.equal(feature(geometry, { building: 'house', name: 'Home' })?.properties.name, undefined);
  assert.equal(feature(geometry, { amenity: 'hospital' })?.properties.kind, 'hospital');
  assert.equal(feature(geometry, { amenity: 'hospital', building: 'yes' })?.tippecanoe.layer, 'building');
});

function dimensions(tags: Record<string, string>) {
  return feature({ type: 'Polygon', coordinates: [] }, { building: 'yes', ...tags })!.properties;
}

test('retains the four height tags and prefers metres over storeys for both ends', () => {
  const block = dimensions({ height: '17.5 m', min_height: '2', 'building:levels': '5', 'building:min_level': '1' });
  assert.equal(block.height, 17.5);
  assert.equal(block.min_height, 2);
  assert.equal(block['building:levels'], 5);
  assert.equal(block['building:min_level'], 1);
  assert.equal(block.render_height, 17.5);
  assert.equal(block.render_base, 2);
  assert.equal(dimensions({ height: '10 ft' }).render_height, 3.048);
  const lhc = dimensions({ height: 'unknown', 'building:levels': '5', 'building:min_level': '1' });
  assert.equal(lhc.render_height, 16);
  assert.equal(lhc.render_base, 3.2);
  assert.equal(dimensions({ height: '4', min_height: '4' }).render_base, 0);
  assert.equal(dimensions({ height: '-5', 'building:levels': '0' }).render_height, 6.4);
});

test('estimates low shelters, ordinary buildings and taller campus blocks before tiling', () => {
  for (const building of ['shed', 'roof', 'shelter']) assert.equal(dimensions({ building }).render_height, 3);
  assert.equal(dimensions({ amenity: 'shelter' }).render_height, 3);
  assert.equal(dimensions({}).render_height, 6.4);
  assert.equal(dimensions({ building: 'college' }).render_height, 9.6);
  assert.equal(dimensions({ name: 'Cautley Bhawan' }).render_height, 9.6);
  assert.equal(dimensions({ name: 'Bhawan', 'building:levels': '2' }).render_height, 6.4);
  assert.equal(dimensions({ name: 'Bhawan', access: 'private' }).render_height, 6.4);
});

test('map checks reject old tiles, invalid measurements and empty extrusions', () => {
  const valid = { render_height: 16, render_base: 0 };
  checkDimensions(valid, 'tile');
  for (const bad of [{}, { ...valid, render_base: 16 }, { ...valid, render_height: NaN }, { ...valid, render_base: -1 }]) {
    assert.throws(() => checkDimensions(bad, 'tile'), /dimensions/);
  }
  for (const key of ['height', 'min_height', 'building:levels', 'building:min_level']) {
    assert.throws(() => checkDimensions({ ...valid, [key]: 'bad' }, 'tile'), /Invalid/);
  }
});

test('remembers the building mode across links and preserves a saved two-finger pitch', () => {
  const saved = (mode: string) => () => ({ getItem: () => mode });
  assert.equal(initialPitch(undefined, saved('3D')), 50);
  assert.equal(initialPitch(38, saved('3D')), 38);
  assert.equal(initialPitch(38, saved('2D')), 0);
  assert.equal(initialPitch(18, saved('invalid')), 18);
  assert.equal(initialPitch(20, () => { throw new Error('Storage blocked'); }), 20);
});

test('switches between footprints and extrusions in place', () => {
  const visible = new Set<string>();
  const map = {
    setLayoutProperty(id: string, key: string, value: string) {
      assert.equal(key, 'visibility');
      if (value === 'visible') visible.add(id);
      else visible.delete(id);
    },
  } as unknown as Parameters<typeof setBuildingMode>[0];
  for (const mode of ['2D', '3D', '2D'] as const) {
    setBuildingMode(map, mode);
    assert.deepEqual([...visible], mode === '3D' ? ['buildings-3d', 'landmark-footprints', 'landmarks'] : ['buildings']);
  }
});

test('rejects an incomplete tile grid and a grid that has lost its features', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'naksha-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => checkMap(dir), /ENOENT/);
  for (const path of tilePaths()) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '');
  }
  assert.throws(() => checkMap(dir), /Zoom 14: expected at least .* building/);
});

test('the availability samples are distinct campus tiles in the generated tile grid', () => {
  const root = new URL('https://example.org/mergefest-naksha/map/');
  const paths = new Set(tilePaths());
  const samples = campusTileUrls(root).map((url) => url.href.slice(root.href.length));
  assert.equal(new Set(samples).size, 2);
  assert.ok(samples.every((path) => paths.has(path)));

  const previewSamples = campusTileUrls(root, [14, 15, 17]).map((url) => url.href.slice(root.href.length));
  assert.equal(previewSamples.length, 3);
  assert.ok(previewSamples.every((path) => paths.has(path)));
});

test('both themes use local tiles and glyphs under the configured Pages path', () => {
  for (const dark of [true, false]) {
    const root = new URL('https://example.org/mergefest-naksha/pr-123/map/');
    const style = basemap(root, dark, [{
      type: 'Feature',
      properties: { id: 'library', name: 'Campus Library', category: 'academic', osm: 'way/42' },
      geometry: { type: 'Point', coordinates: CAMPUS_CENTER },
    }]);
    assert.deepEqual(validateStyleMin(style), []);
    assert.equal(style.glyphs, root.href + 'fonts/{fontstack}/{range}.pbf');
    const source = style.sources.openmaptiles!;
    assert.equal(source.type, 'vector');
    assert.deepEqual(source.tiles, [root.href + '{z}/{x}/{y}.pbf']);
    assert.match(source.attribution!, /OpenStreetMap contributors/);
    assert.ok(style.layers.some(l => 'source-layer' in l && l['source-layer'] === 'building'));
    assert.doesNotMatch(JSON.stringify(style), /openfreemap/i);

    const mask = style.sources['campus-mask'];
    assert.equal(mask?.type, 'geojson');
    if (mask?.type !== 'geojson') throw new Error('Campus mask must be GeoJSON');
    const maskFeature = mask.data as Feature<Polygon>;
    assert.equal(maskFeature.geometry.type, 'Polygon');
    assert.equal(maskFeature.geometry.coordinates.length, 2, 'the campus outline must remain a clear hole');
    const outer = maskFeature.geometry.coordinates[0]!;
    assert.ok(Math.min(...outer.map(([lng]) => lng!)) < MAP_BOUNDS[0][0] - 1.9);
    assert.ok(Math.max(...outer.map(([lng]) => lng!)) > MAP_BOUNDS[1][0] + 1.9);
    assert.ok(Math.min(...outer.map(([, lat]) => lat!)) < MAP_BOUNDS[0][1] - 1.9);
    assert.ok(Math.max(...outer.map(([, lat]) => lat!)) > MAP_BOUNDS[1][1] + 1.9);
    const layerIndex = (id: string) => style.layers.findIndex((layer) => layer.id === id);
    assert.ok(layerIndex('buildings') < layerIndex('outside-campus'));
    assert.ok(layerIndex('outside-campus') < layerIndex('campus-outline'));
    assert.ok(layerIndex('campus-outline') < layerIndex('road-names'));
    assert.ok(layerIndex('campus-outline') < layerIndex('buildings-3d'));
    assert.ok(layerIndex('buildings-3d') < layerIndex('road-names'));
    const blocks = style.layers.find(l => l.id === 'buildings-3d');
    assert.equal(blocks?.type, 'fill-extrusion');
    assert.equal(blocks.layout?.visibility, 'none');
    assert.doesNotMatch(JSON.stringify(blocks.filter ?? []), /"zoom"/);
    assert.ok(layerIndex('outside-campus') < layerIndex('path-names'));
    assert.ok(layerIndex('outside-campus') < layerIndex('road-names'));

    const roadNames = style.layers.find((layer) => layer.id === 'road-names');
    assert.ok(roadNames && 'source-layer' in roadNames);
    assert.equal(roadNames['source-layer'], 'road');
    assert.deepEqual(roadNames.filter, ['has', 'name']);
    assert.equal(roadNames.minzoom, 15);

    const outline = style.sources['campus-outline'];
    assert.equal(outline?.type, 'geojson');
    if (outline?.type !== 'geojson') throw new Error('Campus outline must be GeoJSON');
    const outlineFeature = outline.data as Feature<LineString>;
    assert.equal(outlineFeature.geometry.type, 'LineString');
    assert.deepEqual(outlineFeature.geometry.coordinates, CAMPUS_BOUNDARY);
  }
});

test('generated tiles cover all four corners of the pannable area at each zoom', () => {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  assert.ok(TILE_BOUNDS[0] < west && TILE_BOUNDS[1] < south && TILE_BOUNDS[2] > east && TILE_BOUNDS[3] > north);
  const tiles = [...tilePaths()].map(path => {
    const [z, x, y] = path.replace('.pbf', '').split('/').map(Number) as [number, number, number];
    return { z, ...tileBounds({ z, x, y }) };
  });
  for (let z = 14; z <= 17; z++) {
    for (const lng of [west, east]) {
      for (const lat of [south, north]) {
        assert.ok(tiles.some(t => t.z === z && t.west <= lng && t.east >= lng && t.south <= lat && t.north >= lat));
      }
    }
  }
});

test('3D landmarks take the place of their plain 3D buildings and sit above the campus shade', () => {
  for (const dark of [true, false]) {
    const style = basemap(new URL('https://example.org/map/'), dark, []);
    assert.deepEqual(validateStyleMin(style), []);
    const layer = (id: string) => style.layers.find((l) => l.id === id);
    const extrusion = (id: string) => {
      const found = layer(id);
      if (found?.type !== 'fill-extrusion') throw new Error(`${id} must be a 3D layer`);
      return found;
    };
    const extruded = style.layers.flatMap((l, i) => (l.type === 'fill-extrusion' ? [i] : []));
    assert.deepEqual(extruded.map((i) => style.layers[i]!.id), ['buildings-3d', 'landmark-footprints', 'landmarks']);
    assert.equal(extruded[2]! - extruded[0]!, 2, 'the 3D layers are next to each other');
    assert.ok(style.layers.findIndex((l) => l.id === 'campus-outline') < extruded[0]!);
    assert.ok(extruded[2]! < style.layers.findIndex((l) => l.id === 'road-names'));

    const plain = extrusion('buildings-3d');
    const blocks = extrusion('landmark-footprints');
    const models = extrusion('landmarks');
    assert.deepEqual(plain.filter, NOT_MODELLED);
    assert.deepEqual(['!', blocks.filter], NOT_MODELLED, 'every building is in exactly one of the two');
    assert.deepEqual(blocks.paint, plain.paint, 'until its model is there, a landmark looks like any other building');
    assert.equal(blocks.maxzoom, undefined, 'until the models are drawn, the blocks show at every zoom');
    assert.equal(models.minzoom, MODEL_ZOOM);
    assert.equal(models.paint?.['fill-extrusion-opacity'], 0, 'hidden until the blocks step aside, so they never overlap');
    for (const { layout } of [plain, blocks, models]) assert.equal(layout?.visibility, 'none', 'the map starts flat');
    const flat = layer('buildings');
    assert.ok(flat && !('filter' in flat), 'the flat map draws the landmarks too');
    assert.deepEqual([...LANDMARK_OSM_IDS].sort(), LANDMARKS.map((l) => l.osm).sort());

    const source = style.sources[LANDMARK_SOURCE];
    if (source?.type !== 'geojson') throw new Error('Landmarks must be GeoJSON');
    assert.deepEqual((source.data as { features: Feature[] }).features, [], 'the pieces are fetched, not part of the style');
  }
});
