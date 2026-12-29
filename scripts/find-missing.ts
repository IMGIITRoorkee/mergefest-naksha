// Lists named places on OpenStreetMap that Naksha doesn't have yet, for a person to review.
// It never writes to data/places.geojson. Run with: npm run find-missing
import { readFileSync } from 'node:fs';
import campusBoundary from '../data/campus-boundary.json' with { type: 'json' };
import { CAMPUS_BOUNDS, isOnCampus, type LngLat } from '../src/campus.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';
import type { Place, PlaceCollection } from '../src/places.ts';
import { ACADEMIC, STUDENT_HOUSING } from './classify-buildings.ts';
import { distanceMetres } from './osm-lookup.ts';
import { computeOsmCenter, parseOsmRef, type OsmElement } from './osm-place.ts';

type Tags = Record<string, string>;
type Elements = Map<string, OsmElement>;

/** Features someone decided don't belong on the map: the OpenStreetMap reference, then the reason. */
export type Ignored = Record<string, string>;

export interface Missing {
  name: string;
  category: Category | undefined;
  /** The best feature to add comes first. */
  refs: string[];
}

const USER_AGENT = 'Naksha-find-missing/1.0 (https://github.com/IMGIITRoorkee/mergefest-naksha)';
const CAMPUS_REF = campusBoundary.features[0]!.properties.osm;
// "LIBRARY" has to be right at the library. The exact name can be further off, like another block of a hostel.
const PART_OF_NAME_METRES = 30;
const EXACT_NAME_METRES = 100;

const PRIVATE_HOMES = ['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'apartments'];

/** Why this kind of feature is never a place on the map, following data/README.md. */
function reasonToSkip(ref: string, name: string, tags: Tags): string | undefined {
  if (ref === CAMPUS_REF || tags.boundary || tags.place || tags.landuse === 'military') return 'whole areas';
  if (tags.highway || tags.route) return 'roads and paths';
  if (tags.leisure === 'garden' || /\blawn\b/i.test(name)) return 'lawns';
  if (/^[a-z]\s*-?\s*block$/i.test(name)) return 'single hostel blocks';
  if (tags.indoor || tags.room || /^room\b|\bserver room\b/i.test(name)) return 'rooms';
  if (PRIVATE_HOMES.includes(tags.building ?? '')) return 'private homes';
  if (tags.building === 'guardhouse' || /\b(security|guard) (post|room|cabin|hut)\b/i.test(name)) return 'security posts';
  return undefined;
}

/** A first guess for the reviewer. Undefined when neither the tags nor the name say enough. */
function guessCategory(name: string, tags: Tags): Category | undefined {
  const is = (key: string, ...values: string[]) => values.includes(tags[key] ?? '');
  if (is('amenity', 'restaurant', 'cafe', 'fast_food', 'food_court') || /\b(canteen|mess)\b/i.test(name)) return 'food';
  if (tags.shop) return 'shops';
  if (tags.healthcare || is('amenity', 'hospital', 'clinic', 'doctors', 'dentist', 'pharmacy')) return 'health';
  if (is('amenity', 'bank', 'atm', 'post_office', 'parking')) return 'services';
  if (is('amenity', 'taxi')) return 'transport';
  if (tags.sport || is('leisure', 'stadium', 'sports_centre', 'pitch', 'swimming_pool') || /\bground\b/i.test(name)) return 'sports';
  if (is('building', 'dormitory') || STUDENT_HOUSING.test(name)) return 'bhawan';
  if (is('amenity', 'place_of_worship', 'theatre') || is('tourism', 'artwork') || is('barrier', 'gate') || tags.historic) return 'landmark';
  if (is('building', 'university', 'college', 'school') || is('landuse', 'education')
    || is('amenity', 'school', 'college', 'research_institute') || ACADEMIC.test(name)) return 'academic';
  return undefined;
}

const FILLER = new Set(['the', 'of', 'and', 'department', 'iit', 'iitr', 'roorkee', 'new']);
const SAME_WORD: Record<string, string> = { center: 'centre', bhavan: 'bhawan' };

/** The words that tell places apart, so "Hydrology" and "Department of Hydrology" agree. */
function wordsOf(name: string): Set<string> {
  const words = name.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const telling = words.map(word => SAME_WORD[word] ?? word).filter(word => !FILLER.has(word));
  return new Set(telling.length ? telling : words);
}

/** Everything OpenStreetMap has around campus, in one request. Throws unless the answer is complete. */
export async function fetchCampus(request = fetch): Promise<OsmElement[]> {
  const { west, south, east, north } = CAMPUS_BOUNDS;
  const response = await request(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${west},${south},${east},${north}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`OpenStreetMap returned HTTP ${response.status}`);
  const elements: unknown = (await response.json())?.elements;
  if (!Array.isArray(elements)) throw new Error('OpenStreetMap returned an invalid response');
  if (!elements.some(({ type, id }) => `${type}/${id}` === CAMPUS_REF)) {
    throw new Error('OpenStreetMap returned an incomplete response, without the campus itself');
  }
  return elements;
}

export function findMissing(all: OsmElement[], places: readonly Place[], ignored: Ignored) {
  // A long road or a city boundary comes with only its nearby members, so drop the rest.
  const present = new Set(all.map(el => `${el.type}/${el.id}`));
  const elements: Elements = new Map(all.map(el => [`${el.type}/${el.id}`, el.type === 'relation'
    ? { ...el, members: el.members?.filter(m => present.has(`${m.type}/${m.ref}`)) }
    : el]));
  const linked = new Set(places.flatMap(({ properties: { osm, buildings = [] } }) => [osm, ...buildings]));
  const known = places.map(place => {
    const feature = elements.get(place.properties.osm ?? '');
    const { name, aliases = [] } = place.properties;
    const names = [name, ...aliases, feature?.tags?.name ?? ''].filter(Boolean).map(wordsOf);
    return { point: place.geometry.coordinates, feature, names };
  });

  /** Another feature of a place we have: its name adds no new word, and it's close by. */
  function isKnown(name: string, feature: OsmElement, centre: LngLat): boolean {
    const words = wordsOf(name);
    return known.some(place => {
      const matches = place.names.filter(names => [...words].every(word => names.has(word)));
      if (!matches.length) return false;
      const limit = matches.some(names => names.size === words.size) ? EXACT_NAME_METRES : PART_OF_NAME_METRES;
      return distanceMetres(place.point, feature, elements) <= limit
        || (place.feature !== undefined && distanceMetres(centre, place.feature, elements) <= limit);
    });
  }

  const skipped = new Map<string, number>();
  const groups = new Map<string, { ref: string; name: string; tags: Tags; rank: number }[]>();
  for (const [ref, el] of elements) {
    const tags = el.tags ?? {};
    // Anyone can edit OpenStreetMap, so keep control characters out of the terminal.
    const name = tags.name?.replace(/\p{C}/gu, ' ').trim();
    if (!name || linked.has(ref)) continue;
    const reason = Object.hasOwn(ignored, ref) ? 'in data/osm-ignored.json' : reasonToSkip(ref, name, tags);
    if (reason) {
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
      continue;
    }
    // Nothing of this relation is near campus.
    if (el.type === 'relation' && !el.members?.length) continue;
    const centre = computeOsmCenter(parseOsmRef(ref), el, all);
    if (!isOnCampus(centre) || isKnown(name, el, centre)) continue;
    const key = [...wordsOf(name)].sort().join(' ');
    // The building is the best one to link, and the grounds around it the worst.
    const rank = tags.building && el.type !== 'node' ? 0 : tags.landuse ? 2 : 1;
    groups.set(key, [...groups.get(key) ?? [], { ref, name, tags, rank }]);
  }

  const missing = [...groups.values()].map((features): Missing => {
    features.sort((a, b) => a.rank - b.rank);
    return {
      name: features[0]!.name,
      category: features.map(({ name, tags }) => guessCategory(name, tags)).find(Boolean),
      refs: features.map(({ ref }) => ref),
    };
  });
  return { missing: missing.sort((a, b) => a.name.localeCompare(b.name, 'en')), skipped };
}

export function formatReport({ missing, skipped }: ReturnType<typeof findMissing>): string {
  const lines = [`${missing.length} named ${missing.length === 1 ? 'place' : 'places'} on OpenStreetMap may be missing from Naksha.`];
  for (const category of [...Object.keys(CATEGORIES) as Category[], undefined]) {
    const group = missing.filter(place => place.category === category);
    if (!group.length) continue;
    lines.push('', `## ${category ? CATEGORIES[category].label : 'Category unclear, choose one yourself'} (${group.length})`);
    for (const { name, refs } of group) {
      lines.push(
        '', name,
        ...refs.map(ref => `  https://www.openstreetmap.org/${ref}`),
        `  npm run add-place -- ${refs[0]} --category ${category ?? 'CATEGORY'}`,
      );
    }
  }
  if (skipped.size) {
    lines.push('', `Left out: ${[...skipped].map(([reason, count]) => `${count} ${reason}`).join(', ')}.`);
  }
  lines.push('', 'Check each place before adding it: see data/README.md. Source: © OpenStreetMap contributors.');
  return lines.join('\n');
}

export function validateIgnored(ignored: Ignored): void {
  for (const [ref, reason] of Object.entries(ignored)) {
    if (parseOsmRef(ref).canonical !== ref) throw new Error(`data/osm-ignored.json: write "${ref}" without spaces`);
    if (typeof reason !== 'string' || !reason.trim()) throw new Error(`data/osm-ignored.json: ${ref} needs a reason`);
  }
}

if (import.meta.main) {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));
  const places: PlaceCollection = read('places.geojson');
  const ignored: Ignored = read('osm-ignored.json');
  validateIgnored(ignored);
  try {
    console.log(formatReport(findMissing(await fetchCampus(), places.features, ignored)));
  } catch (error) {
    console.error(`Could not look for missing places: ${(error as Error).message}.`);
    console.error("This doesn't mean that nothing is missing. Try again in a few minutes.");
    process.exitCode = 1;
  }
}
