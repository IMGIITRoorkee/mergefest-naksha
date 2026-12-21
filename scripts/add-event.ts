import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkEvents, type CampusEvent } from '../src/events.ts';
import type { PlaceCollection } from '../src/places.ts';
import { formatEvents, roorkeeTime, suggestPlaces } from './event-data.ts';

function main() {
  const { values } = parseArgs({ options: {
    title: { type: 'string' },
    place: { type: 'string' },
    start: { type: 'string' },
    end: { type: 'string' },
    url: { type: 'string' },
  } });
  const { title, place, start, end, url } = values;
  if (!title || !place || !start || !end) {
    throw new Error('Usage: npm run add-event -- --place ID --title TITLE --start "YYYY-MM-DD HH:mm" --end "YYYY-MM-DD HH:mm" [--url HTTPS_URL]');
  }

  const places: PlaceCollection = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8'));
  const ids = new Set(places.features.map(feature => feature.properties.id));
  const file = new URL('../data/events.json', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const events: unknown = JSON.parse(text);
  const event = { id: randomUUID(), title: title.trim(), place, start: roorkeeTime(start, 'start'), end: roorkeeTime(end, 'end'), url };
  const updated = Array.isArray(events) ? [...events, event] : events;
  const errors = checkEvents(updated, ids);
  if (errors.length) {
    const suggestions = ids.has(place) ? [] : suggestPlaces(place, ids);
    if (suggestions.length) errors.push(`Unknown place "${place}". Did you mean ${suggestions.join(' or ')}?`);
    throw new Error(errors.join('\n'));
  }
  if (text !== formatEvents(events as CampusEvent[])) {
    throw new Error('Run npm run fix-data before adding an event to avoid reformatting unrelated entries.');
  }
  writeFileSync(file, formatEvents(updated as CampusEvent[]));
  console.log(`Added "${event.title}" (id: ${event.id}) at ${place} to data/events.json.`);
}

try {
  main();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
