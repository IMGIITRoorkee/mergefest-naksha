// Checks data/places.geojson, data/events.json and data/holidays.json. Run with `npm run check-data`.
// With --fix it also rewrites places.geojson in its standard layout (`npm run fix-data`).
import { readFileSync, writeFileSync } from 'node:fs';
import { checkEvents } from '../src/events.ts';
import { checkHolidays } from '../src/holidays.ts';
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

let holidays: unknown;
try {
  holidays = JSON.parse(readFileSync(new URL('../data/holidays.json', import.meta.url), 'utf8'));
} catch (error) {
  console.error(`data/holidays.json is not valid JSON: ${(error as Error).message}`);
  process.exit(1);
}

const holidayErrors = checkHolidays(holidays);
if (holidayErrors.length > 0) {
  console.error(`data/holidays.json has ${holidayErrors.length} problem(s):`);
  for (const message of holidayErrors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(`data/holidays.json is fine: ${(holidays as unknown[]).length} holidays.`);