import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Place, PlaceCollection } from '../src/places.ts';

const inputs = [
  '.github/actions/build-map/action.yml',
  'scripts/map-inputs.ts',
  'scripts/build-map.ts',
  'scripts/map-source.ts',
  'scripts/check-map.ts',
  'scripts/map-data.ts',
  'scripts/map-search.ts',
  'scripts/classify-buildings.ts',
  'scripts/sports-fields.ts',
  'scripts/campus-svg.ts',
  'src/building-highlight.ts',
  'src/building-use.ts',
  'src/buildings.ts',
  'src/map-search.ts',
  'src/place-filter.ts',
  'src/path-details.ts',
  'src/campus.ts',
  'src/campus-projection.ts',
  'data/campus-boundary.json',
];

export function fontRanges(names: Iterable<string>): Set<number> {
  const ranges = new Set([0]);
  for (const name of names) {
    for (const char of name) ranges.add(char.charCodeAt(0) & 0xff00);
  }
  return ranges;
}

export function mapInputs(places: readonly Place[], read = (file: string) => readFileSync(file, 'utf8')): string {
  const hash = createHash('sha256');
  for (const file of inputs) {
    hash.update(file).update('\0').update(read(file).replaceAll('\r\n', '\n')).update('\0');
  }
  const buildings = places.map(({ properties, geometry }) =>
    JSON.stringify([properties.category, properties.osm, geometry.coordinates]),
  ).sort();
  const ranges = fontRanges(places.map(place => place.properties.name));
  return hash.update(JSON.stringify([buildings, [...ranges].sort((a, b) => a - b)])).digest('hex');
}

if (import.meta.main) {
  const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
  const saved = readFileSync(0, 'utf8').trim();
  if (saved === mapInputs(places.features)) {
    console.log('Map inputs match. Reusing checked tiles.');
  } else {
    console.log('Map inputs missing or changed. Rebuilding tiles.');
    process.exitCode = 1;
  }
}
