import { isOnCampus, type LngLat } from './campus.ts';
import { CATEGORIES, isCategory } from './categories.ts';
import { osmUrl } from './osm.ts';
import { formatPlaces, ID_PATTERN, OSM_PATTERN, validatePlaces, type Place, type PlaceCollection } from './places.ts';
import { normalizePlaceQuery } from './search.ts';

export interface PlaceDraft {
  original: string;
  name: string;
  id: string;
  category: string;
  source: string;
  osm: string;
  confirmed: boolean;
  pin: LngLat | null;
}

export function newDraft(place?: Place): PlaceDraft {
  const p = place?.properties;
  return {
    original: p?.id ?? '',
    name: p?.name ?? '',
    id: p?.id ?? '',
    category: p?.category ?? '',
    source: '',
    osm: p?.osm ?? '',
    confirmed: false,
    pin: place?.geometry.coordinates ?? null,
  };
}

export function restoreDraft(text: string, places: Place[]): PlaceDraft | null {
  try {
    return validDraft(JSON.parse(text), places);
  } catch {
    return null;
  }
}

function validDraft(d: any, places: Place[]): PlaceDraft | null {
  if (!d || !['original', 'name', 'id', 'category', 'source', 'osm'].every(key => typeof d[key] === 'string')) return null;
  if (typeof d.confirmed !== 'boolean' || (d.original && !places.some(p => p.properties.id === d.original))) return null;
  if (d.pin !== null && !(Array.isArray(d.pin) && d.pin.length === 2 && d.pin.every(Number.isFinite)
    && Math.abs(d.pin[0]) <= 180 && Math.abs(d.pin[1]) <= 90)) return null;
  return d;
}

export const draftStorageKey = 'naksha.place-draft.v2';
const legacyKey = 'naksha.place-draft.v1';

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

type DraftChange =
  | { status: 'saved' | 'unavailable' }
  | { status: 'conflict'; saved: PlaceDraft | undefined };

export function sameDraft(left: PlaceDraft | undefined, right: PlaceDraft | undefined): boolean {
  if (!left || !right) return left === right;
  return left.original === right.original && left.name === right.name && left.id === right.id
    && left.category === right.category && left.source === right.source && left.osm === right.osm
    && left.confirmed === right.confirmed && left.pin?.[0] === right.pin?.[0] && left.pin?.[1] === right.pin?.[1];
}

export function openDrafts(places: Place[], storage: () => DraftStorage = () => localStorage) {
  let drafts = new Map<string, PlaceDraft>();
  // Keep unsaved changes usable in this editor if storage is blocked or full.
  const unsaved = new Map<string, { draft: PlaceDraft | undefined; expected: PlaceDraft | undefined }>();
  let available = true;

  function read(db: DraftStorage) {
    const entries = new Map<string, PlaceDraft>();
    const raw = db.getItem(draftStorageKey);
    const legacy = raw === null ? restoreDraft(db.getItem(legacyKey) ?? 'null', places) : null;
    if (legacy) entries.set(legacy.original, legacy);
    if (raw) {
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { /* A new save can replace invalid JSON. */ }
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          const draft = validDraft(entry, places);
          if (draft) entries.set(draft.original, draft);
        }
      }
    }
    drafts = entries;
    return legacy;
  }

  function persist(db: DraftStorage, entries: Map<string, PlaceDraft>): void {
    db.setItem(draftStorageKey, JSON.stringify([...entries.values()]));
    drafts = entries;
    available = true;
  }

  async function withLock<T>(operation: () => T): Promise<T> {
    const locks = globalThis.window?.navigator.locks;
    return locks ? locks.request(draftStorageKey, () => operation()) : operation();
  }

  function refresh(): boolean {
    try {
      read(storage());
      return true;
    } catch {
      available = false;
      return false;
    }
  }

  let migrate = false;
  try {
    migrate = !!read(storage());
  } catch {
    available = false;
  }

  const ready = migrate ? withLock(() => {
    const db = storage();
    if (read(db)) {
      persist(db, drafts);
      db.removeItem(legacyKey);
    }
  }).catch(() => { available = false; }) : Promise.resolve();

  async function change(
    original: string, draft: PlaceDraft | undefined, expected: PlaceDraft | undefined,
  ): Promise<DraftChange> {
    try {
      return await withLock((): DraftChange => {
        const db = storage();
        const legacy = read(db);
        const saved = drafts.get(original);
        if (!sameDraft(saved, expected)) return { status: 'conflict', saved };

        const entries = new Map(drafts);
        // Reinsertion puts the most recently edited draft last.
        entries.delete(original);
        if (draft) entries.set(original, draft);
        if (draft || saved || legacy) persist(db, entries);
        else available = true;
        unsaved.delete(original);
        return { status: 'saved' };
      });
    } catch {
      available = false;
      unsaved.delete(original);
      unsaved.set(original, { draft, expected });
      return { status: 'unavailable' };
    }
  }

  return {
    ready,
    refresh,
    get available() { return available; },
    get latest() {
      const entries = new Map(drafts);
      for (const [original, { draft }] of unsaved) {
        entries.delete(original);
        if (draft) entries.set(original, draft);
      }
      return [...entries.values()].at(-1);
    },
    get(original: string) {
      const pending = unsaved.get(original);
      return pending ? pending.draft : drafts.get(original);
    },
    baseline(original: string) {
      const pending = unsaved.get(original);
      return pending ? pending.expected : drafts.get(original);
    },
    saved(original: string) { return drafts.get(original); },
    clearUnsaved(original: string) { unsaved.delete(original); },
    save(draft: PlaceDraft, expected: PlaceDraft | undefined) {
      return change(draft.original, draft, expected);
    },
    discard(original: string, expected: PlaceDraft | undefined) {
      return change(original, undefined, expected);
    },
  };
}

export function nearbyPlaces(draft: PlaceDraft, places: Place[]): Place[] {
  if (!draft.pin) return [];
  const [lng, lat] = draft.pin;
  const metresPerDegree = 111320;
  const east = metresPerDegree * Math.cos(lat * Math.PI / 180);
  return places.filter(place => {
    const [x, y] = place.geometry.coordinates;
    return place.properties.id !== draft.original && Math.hypot((x - lng) * east, (y - lat) * metresPerDegree) <= 100;
  });
}

type Errors = Partial<Record<keyof PlaceDraft, string>>;

export function reviewPlace(draft: PlaceDraft, places: Place[]) {
  const errors: Errors = {};
  const original = places.find(p => p.properties.id === draft.original);
  const others = places.filter(p => p !== original);
  const id = original?.properties.id ?? draft.id.trim();
  const name = draft.name.trim();
  const osm = draft.osm.trim();
  const { category, pin, source } = draft;

  if (draft.original && !original) errors.original = 'This place is no longer on the map. Choose another place.';
  if (!pin) errors.pin = 'Tap the map or use its centre to place the pin.';
  else if (!isOnCampus(pin)) errors.pin = 'Move the pin inside the IIT Roorkee campus.';
  if (!name) errors.name = 'Enter the name on the building or sign.';
  else if (nearbyPlaces(draft, others).some(({ properties: p }) =>
    [p.name, ...(p.aliases ?? [])].some(value => normalizePlaceQuery(value) === normalizePlaceQuery(name)),
  )) {
    errors.name = 'A place with this name is nearby. Select it above to make a correction.';
  }
  if (!ID_PATTERN.test(id)) errors.id = 'Use lowercase letters, numbers and single hyphens, like central-library.';
  else if (others.some(p => p.properties.id === id)) errors.id = 'This ID is taken. Choose another or correct the existing place.';
  if (!isCategory(category)) errors.category = 'Choose the kind of place.';
  if (source !== 'visit' && source !== 'osm') errors.source = 'Choose how you know this place.';
  if ((osm || source === 'osm') && !OSM_PATTERN.test(osm)) {
    errors.osm = 'Enter the type and number from OpenStreetMap, like way/289730185.';
  } else if (osm && others.some(p => p.properties.osm === osm)) {
    errors.osm = 'That OpenStreetMap feature is already on the map. Select it above to correct it.';
  }
  if (!draft.confirmed) errors.confirmed = 'Please confirm the source before continuing.';
  if (Object.keys(errors).length || !pin || !isCategory(category)) return { errors };

  const place: Place = {
    type: 'Feature',
    properties: { ...original?.properties, id, name, category, osm: osm || undefined },
    geometry: { type: 'Point', coordinates: pin },
  };
  const collection: PlaceCollection = { type: 'FeatureCollection', features: [...others, place] };
  const [problem] = validatePlaces(collection);
  if (problem) return { errors: { original: problem } as Errors };

  const file = formatPlaces(collection);
  const lines = file.split('\n').slice(1, -2);
  const ids = lines.map(line => JSON.parse(line.replace(/,$/, '')).properties.id as string);
  const index = ids.indexOf(id);
  let snippet = lines[index]!;
  let instruction = `Replace the line for “${id}”.`;
  if (!original) {
    if (ids[index + 1]) instruction = `Insert before the line for “${ids[index + 1]}”.`;
    else if (index === 0) instruction = 'Insert inside the empty features list.';
    else {
      instruction = `Replace the last place (“${ids[index - 1]}”) with both lines.`;
      snippet = lines[index - 1] + '\n' + snippet;
    }
  }

  const moved = original && original.geometry.coordinates.some((n, i) => n !== pin[i]);
  const title = original ? `Correct ${original.properties.name}` : `Add ${name}`;
  const details = [
    original ? `Correction for ${original.properties.name} (${id})` : 'Missing place',
    `Name: ${name}`,
    `Category: ${CATEGORIES[category].label}`,
    `Latitude: ${pin[1].toFixed(6)}, longitude: ${pin[0].toFixed(6)}`,
    `Source: ${source === 'visit' ? 'Personal visit' : 'OpenStreetMap'}`,
    osmUrl(osm),
  ].filter(Boolean).join('\n');
  const query = new URLSearchParams({
    template: 'place.yml', title, place: original?.properties.name ?? name,
    problem: !original ? "It's missing" : moved ? "It's in the wrong spot" : 'Its name or category is wrong',
    details,
  });
  const url = `https://github.com/IMGIITRoorkee/mergefest-naksha/issues/new?${query}`;
  return { errors, result: { file, snippet, instruction, details, url } };
}
