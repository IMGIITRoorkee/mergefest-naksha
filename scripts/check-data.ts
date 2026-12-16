// Checks data/places.geojson. Run with `npm run check-data`.
// With --fix it also rewrites the file in its standard layout (`npm run fix-data`).
import { readFileSync, writeFileSync } from 'node:fs';
import { formatPlaces, validatePlaces, type PlaceCollection } from '../src/places.ts';

const file = new URL('../data/places.geojson', import.meta.url);
const fix = process.argv.includes('--fix');
const text = readFileSync(file, 'utf8');

let data: unknown;
try {
  data = JSON.parse(text);
} catch (error) {
  console.error(`data/places.geojson is not valid JSON: ${(error as Error).message}`);
  process.exit(1);
}

const errors = validatePlaces(data);
if (errors.length > 0) {
  console.error(`data/places.geojson has ${errors.length} problem(s):`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}

const formatted = formatPlaces(data as PlaceCollection);
if (formatted !== text) {
  if (fix) {
    writeFileSync(file, formatted);
    console.log('Rewrote data/places.geojson in the standard layout.');
  } else {
    console.error('data/places.geojson is valid but not in the standard layout (places must be sorted by id). Run `npm run fix-data` and commit the result.');
    process.exit(1);
  }
}

const count = (data as PlaceCollection).features.length;
console.log(`data/places.geojson is fine: ${count} places.`);
