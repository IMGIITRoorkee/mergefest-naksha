// Checks data/places.geojson and data/events.json. Run with `npm run check-data`.
// With --fix it also rewrites places.geojson in its standard layout (`npm run fix-data`).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkEvents } from '../src/events.ts';
import { checkPhotos } from '../src/photos.ts';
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

const places = (data as PlaceCollection).features;
console.log(`data/places.geojson is fine: ${places.length} places.`);

let events: unknown;
try {
  events = JSON.parse(readFileSync(new URL('../data/events.json', import.meta.url), 'utf8'));
} catch (error) {
  console.error(`data/events.json is not valid JSON: ${(error as Error).message}`);
  process.exit(1);
}

const eventErrors = checkEvents(events, new Set(places.map((place) => place.properties.id)));
if (eventErrors.length > 0) {
  console.error(`data/events.json has ${eventErrors.length} problem(s):`);
  for (const message of eventErrors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(`data/events.json is fine: ${(events as unknown[]).length} events.`);

const photoFolder = new URL('../public/photos/', import.meta.url);
const photoFiles = new Map(
  (existsSync(photoFolder) ? readdirSync(photoFolder) : [])
    .filter((name) => !name.startsWith('.'))
    .map((name) => [name, readFileSync(new URL(name, photoFolder))] as const),
);
const photos: unknown = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8'));
const photoErrors = checkPhotos(photos, new Set(places.map((place) => place.properties.id)), photoFiles);
if (photoErrors.length > 0) {
  console.error(`data/photos.json has ${photoErrors.length} problem(s):`);
  for (const message of photoErrors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(`data/photos.json is fine: ${(photos as unknown[]).length} photos.`);
