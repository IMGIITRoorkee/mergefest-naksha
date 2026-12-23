import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Place, PlaceCollection } from '../src/places.ts';
import { mapInputs } from '../scripts/map-inputs.ts';

const place: Place = {
  type: 'Feature',
  properties: { id: 'cbri', name: 'Central Building Research Institute', category: 'academic', osm: 'way/1221691528' },
  geometry: { type: 'Point', coordinates: [77.902434, 29.865075] },
};

test('adding CBRI, moving it, changing its use or linking another building invalidates the map', () => {
  const before = mapInputs([place]);
  assert.notEqual(mapInputs([]), before);
  assert.notEqual(mapInputs([{ ...place, geometry: { type: 'Point', coordinates: [77.9025, 29.865075] } }]), before);
  assert.notEqual(mapInputs([{ ...place, properties: { ...place.properties, category: 'sports' } }]), before);
  assert.notEqual(mapInputs([{ ...place, properties: { ...place.properties, osm: 'way/408272816' } }]), before);
});

test('hours, aliases, ordering and edits using the same font ranges reuse the map', () => {
  const other: Place = { ...place, properties: { ...place.properties, category: 'services' } };
  const before = mapInputs([place, other]);
  const properties = { ...place.properties, aliases: ['CBRI'], opening_hours: 'Mo-Fr 09:00-17:00', name: 'CBRI' };
  assert.equal(mapInputs([other, { ...place, properties }]), before);
  assert.notEqual(mapInputs([other, { ...place, properties: { ...properties, name: 'सीबीआरआई' } }]), before);
});

test('map code, tools and campus geometry affect the fingerprint but a README change does not', () => {
  const baseline = mapInputs([place]);
  const changed = (path: string) => mapInputs([place], file =>
    readFileSync(file, 'utf8') + (file === path ? '\nchange' : ''),
  );
  for (const file of [
    'scripts/classify-buildings.ts', 'scripts/sports-fields.ts', 'scripts/campus-svg.ts',
    'scripts/map-source.ts', 'scripts/map-search.ts', 'src/map-search.ts', 'src/place-filter.ts',
    'src/building-highlight.ts', 'src/campus-projection.ts', 'src/path-details.ts',
    'data/campus-boundary.json', '.github/actions/build-map/action.yml',
  ]) assert.notEqual(changed(file), baseline, file);
  assert.equal(changed('README.md'), baseline);
});

test('the workflow command only accepts matching metadata, including a newline from the archive', () => {
  const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
  const current = mapInputs(places.features);
  const check = (input: string) => spawnSync(process.execPath, ['scripts/map-inputs.ts'], { input }).status;
  assert.equal(check(current + '\n'), 0);
  for (const old of ['', '<html>Not found</html>', '0'.repeat(64), current + 'extra']) assert.equal(check(old), 1);
});
