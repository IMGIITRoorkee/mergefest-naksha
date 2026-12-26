import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { newDraft, nearbyPlaces, openDrafts, restoreDraft, reviewPlace, sameDraft, type PlaceDraft } from '../src/place-draft.ts';
import { formatPlaces, validatePlaces, type Place } from '../src/places.ts';

const library: Place = {
  type: 'Feature',
  properties: {
    id: 'library', name: 'Central Library', category: 'academic',
    osm: 'way/123', aliases: ['MGCL'], opening_hours: '24/7',
  },
  geometry: { type: 'Point', coordinates: [77.895, 29.866] },
};
const draft: PlaceDraft = {
  ...newDraft(), name: 'Arts & Crafts', id: 'arts', category: 'student-life',
  pin: [77.89612345, 29.8667778], source: 'visit', confirmed: true,
};

test('a pasted entry matches the canonical file before, between and after existing places', () => {
  const sports: Place = {
    ...library,
    properties: { ...library.properties, id: 'sports', name: 'Sports Ground', osm: 'node/2', aliases: [] },
    geometry: { type: 'Point', coordinates: [77.893, 29.868] },
  };
  const places = [library, sports];
  const lines = formatPlaces({ type: 'FeatureCollection', features: places }).split('\n');
  for (const [id, index] of [['arts', 1], ['pool', 2], ['zoo', 3]] as const) {
    const { result } = reviewPlace({ ...draft, id }, places);
    assert.ok(result);
    const pasted = [...lines];
    if (index === 3) pasted.splice(2, 1, result.snippet);
    else pasted.splice(index, 0, result.snippet);
    assert.equal(pasted.join('\n'), result.file);
    const data = JSON.parse(result.file);
    assert.deepEqual(validatePlaces(data), []);
    assert.equal(formatPlaces(data), result.file);
    assert.deepEqual(data.features[index - 1].geometry.coordinates, [77.896123, 29.866778]);
    assert.equal(data.features[index - 1].properties.osm, undefined);
  }
});

test('a request fills the existing issue form and keeps special characters in the right fields', () => {
  const { result } = reviewPlace({ ...draft, source: 'osm', osm: 'node/234' }, []);
  assert.ok(result);
  const params = new URL(result.url).searchParams;
  assert.equal(params.get('template'), 'place.yml');
  assert.equal(params.get('place'), draft.name);
  assert.equal(params.get('problem'), "It's missing");
  assert.equal(params.get('details'), result.details);
  assert.match(result.details, /openstreetmap.org\/node\/234/);
});

test('corrections keep the original ID, aliases, hours and OSM reference without mutating the map', () => {
  const edit = { ...newDraft(library), source: 'visit', confirmed: true, id: 'changed', name: 'New name' };
  const { result } = reviewPlace(edit, [library]);
  assert.ok(result);
  assert.deepEqual(JSON.parse(result.snippet).properties, { ...library.properties, name: 'New name' });
  assert.equal(JSON.parse(result.file).features.length, 1);
  assert.equal(library.properties.name, 'Central Library');
  assert.equal(new URL(result.url).searchParams.get('problem'), 'Its name or category is wrong');
  const moved = reviewPlace({ ...edit, pin: draft.pin }, [library]).result!;
  assert.equal(new URL(moved.url).searchParams.get('problem'), "It's in the wrong spot");
  assert.deepEqual(nearbyPlaces(edit, [library]), []);
});

test('missing details, invalid coordinates and disallowed sources have field errors', () => {
  const empty = reviewPlace(newDraft(), []);
  assert.equal(empty.result, undefined);
  assert.deepEqual(Object.keys(empty.errors).sort(), ['category', 'confirmed', 'id', 'name', 'pin', 'source']);
  const bad = reviewPlace({
    ...draft, name: ' ', id: '-bad', category: 'other', pin: [29.86, 77.89], source: 'Google Maps',
  }, []);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['category', 'id', 'name', 'pin', 'source']);
  for (const osm of ['', 'node/0', 'way/123', '123']) {
    assert.ok(reviewPlace({ ...draft, source: 'osm', osm }, [library]).errors.osm);
  }
});

test('duplicates are caught by ID, OSM reference and nearby names or aliases', () => {
  assert.ok(reviewPlace({ ...draft, id: 'library' }, [library]).errors.id);
  assert.ok(reviewPlace({ ...draft, osm: 'way/123' }, [library]).errors.osm);
  const near: PlaceDraft = { ...draft, pin: [77.8951, 29.866] };
  assert.deepEqual(nearbyPlaces(near, [library]), [library]);
  assert.deepEqual(nearbyPlaces(draft, [library]), []);
  for (const name of ['CENTRAL library', 'M.G.C.L.']) {
    assert.ok(reviewPlace({ ...near, name }, [library]).errors.name);
  }
});

test('drafts survive reload, ignoring broken data and corrections for a deleted place', () => {
  assert.deepEqual(restoreDraft(JSON.stringify(draft), []), draft);
  assert.deepEqual(restoreDraft(JSON.stringify(newDraft()), []), newDraft());
  for (const text of ['{', 'null', '{}', JSON.stringify({ ...draft, pin: [1] }), JSON.stringify(newDraft(library))]) {
    assert.equal(restoreDraft(text, []), null);
  }
});

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test('switching and reloading keep the new place and both corrections independent', async () => {
  const post = { ...library, properties: { ...library.properties, id: 'post-office', name: 'Post Office' } };
  const db = memoryStorage();
  const open = () => openDrafts([library, post], () => db);
  const drafts = open();
  const correction = { ...newDraft(library), name: 'Library Annex', source: 'osm', confirmed: true };
  const moved = { ...newDraft(post), pin: draft.pin };
  await drafts.save(draft, undefined);
  await drafts.save(correction, undefined);
  const before = [...db.data];
  assert.equal(drafts.get('post-office'), undefined);
  assert.deepEqual([...db.data], before);
  await drafts.save(moved, undefined);
  assert.deepEqual(drafts.get(''), draft);
  assert.deepEqual(drafts.get('library'), correction);
  await drafts.save({ ...draft, id: 'garden' }, draft);
  const restored = open();
  assert.equal(restored.latest?.id, 'garden');
  assert.deepEqual(restored.get('post-office'), moved);
  assert.deepEqual(restored.get('library'), correction);
  await restored.discard('library', correction);
  const remaining = open();
  assert.equal(remaining.get('library'), undefined);
  assert.deepEqual(remaining.get('post-office'), moved);
  assert.equal(remaining.get('')?.id, 'garden');
  await remaining.discard('', remaining.get(''));
  assert.deepEqual(open().latest, moved);
});

const legacyKey = 'naksha.place-draft.v1';
const storageKey = 'naksha.place-draft.v2';

test('migration preserves a v1 correction and discard never resurrects it', async () => {
  const db = memoryStorage();
  const correction = newDraft(library);
  db.setItem(legacyKey, JSON.stringify(correction));
  const open = () => openDrafts([library], () => db);
  const first = open();
  const second = open();
  assert.deepEqual(first.latest, correction);
  await Promise.all([first.ready, second.ready]);
  assert.equal(db.getItem(legacyKey), null);
  assert.deepEqual(open().get('library'), correction);
  await second.discard('library', correction);
  assert.equal(open().latest, undefined);
});

test('failed migration keeps v1 and allows switching in memory even without storage', async () => {
  const db = memoryStorage();
  db.setItem(legacyKey, JSON.stringify(draft));
  const fail = () => { throw new Error('Unavailable'); };
  const drafts = openDrafts([library], () => ({ ...db, setItem: fail }));
  await drafts.ready;
  assert.equal(drafts.available, false);
  assert.equal(db.getItem(legacyKey), JSON.stringify(draft));
  await drafts.save(newDraft(library), undefined);
  assert.deepEqual(drafts.get(''), draft);
  const blocked = openDrafts([], fail);
  await blocked.save(draft, undefined);
  assert.equal(blocked.available, false);
  assert.deepEqual(blocked.get(''), draft);
  await blocked.discard('', undefined);
  assert.equal(blocked.latest, undefined);
});

test('broken JSON, invalid pins and deleted places do not prevent recovery', () => {
  const db = memoryStorage();
  db.setItem(storageKey, '{');
  const open = () => openDrafts([], () => db);
  assert.equal(open().latest, undefined);
  db.setItem(storageKey, JSON.stringify([draft, null, { ...draft, pin: [999, 0] }, newDraft(library)]));
  assert.deepEqual(open().latest, draft);
});

test('two editors preserve independent corrections and a new draft after a discard', async () => {
  const post = { ...library, properties: { ...library.properties, id: 'post-office', name: 'Post Office' } };
  const db = memoryStorage();
  const open = () => openDrafts([library, post], () => db);
  const first = open();
  const second = open();
  const libraryEdit = { ...newDraft(library), name: 'Library Annex', source: 'visit', confirmed: true };
  const postEdit = { ...newDraft(post), name: 'Post Office Annex', source: 'osm', osm: 'node/2', pin: draft.pin };
  assert.deepEqual(await Promise.all([
    first.save(libraryEdit, undefined),
    second.save(postEdit, undefined),
  ]), [{ status: 'saved' }, { status: 'saved' }]);
  assert.deepEqual(open().get('library'), libraryEdit);
  assert.deepEqual(open().get('post-office'), postEdit);

  const stale = open();
  assert.deepEqual(await second.save(draft, undefined), { status: 'saved' });
  assert.deepEqual(await first.discard('library', libraryEdit), { status: 'saved' });
  const nextPost = { ...postEdit, name: 'Post Office Counter' };
  assert.deepEqual(await stale.save(nextPost, postEdit), { status: 'saved' });
  const restored = open();
  assert.equal(restored.get('library'), undefined);
  assert.deepEqual(restored.get('post-office'), nextPost);
  assert.deepEqual(restored.get(''), draft);
});

test('same-draft saves and discards require a choice against the current version', async () => {
  const db = memoryStorage();
  const open = () => openDrafts([], () => db);
  const first = open();
  const second = open();
  const mine = { ...draft, name: 'Workshop' };
  assert.deepEqual(await first.save(draft, undefined), { status: 'saved' });
  second.refresh();
  assert.deepEqual(await second.save(mine, undefined), { status: 'conflict', saved: draft });
  assert.deepEqual(await second.discard('', undefined), { status: 'conflict', saved: draft });
  assert.deepEqual(open().get(''), draft);

  assert.deepEqual(await first.discard('', draft), { status: 'saved' });
  assert.deepEqual(await second.save(mine, draft), { status: 'conflict', saved: undefined });
  assert.equal(open().get(''), undefined);
  assert.deepEqual(await second.save(mine, undefined), { status: 'saved' });
  assert.deepEqual(open().get(''), mine);
});

test('Hindi name, nicknames and opening hours are validated, trimmed, deduplicated and reflected in GeoJSON and issue output', () => {
  const fullDraft: PlaceDraft = {
    ...draft,
    name_hi: '  कला एवं शिल्प  ',
    aliases: ' Arts,  arts ,  A.C. , , Club ',
    opening_hours: ' Mo-Fr 09:00-17:00 ',
  };
  const { errors, result } = reviewPlace(fullDraft, [library]);
  assert.deepEqual(errors, {});
  assert.ok(result);
  const props = JSON.parse(result.snippet.replace(/,$/, '')).properties;
  assert.equal(props.name_hi, 'कला एवं शिल्प');
  assert.deepEqual(props.aliases, ['Arts', 'A.C.', 'Club']);
  assert.equal(props.opening_hours, 'Mo-Fr 09:00-17:00');
  assert.match(result.details, /Hindi name: कला एवं शिल्प/);
  assert.match(result.details, /Nicknames: Arts, A\.C\., Club/);
  assert.match(result.details, /Opening hours: Mo-Fr 09:00-17:00/);

  // Empty optional fields are omitted from GeoJSON and details.
  const emptyOptional = reviewPlace({ ...draft, name_hi: ' ', aliases: ' , ', opening_hours: ' ' }, [library]).result!;
  const emptyProps = JSON.parse(emptyOptional.snippet.replace(/,$/, '')).properties;
  assert.equal('name_hi' in emptyProps, false);
  assert.equal('aliases' in emptyProps, false);
  assert.equal('opening_hours' in emptyProps, false);
  assert.doesNotMatch(emptyOptional.details, /Hindi name:|Nicknames:|Opening hours:/);

  // Field-level errors for non-Devanagari/Latin name_hi, duplicate alias, and invalid opening_hours.
  const invalid = reviewPlace({
    ...draft,
    name_hi: 'Central पुस्तकालय',
    aliases: 'm.g.c.l.',
    opening_hours: '9 to 5',
  }, [library]);
  assert.equal(invalid.result, undefined);
  assert.ok(invalid.errors.name_hi);
  assert.ok(invalid.errors.aliases);
  assert.ok(invalid.errors.opening_hours);
  assert.ok(reviewPlace({ ...draft, name_hi: 'Central Library' }, [library]).errors.name_hi);
});

test('editing only Hindi name, nicknames or opening hours counts as a change and uses the matching place.yml option', () => {
  const base = { ...newDraft(library), source: 'visit', confirmed: true };
  assert.equal(sameDraft(base, { ...base, name_hi: 'पुस्तकालय' }), false);
  assert.equal(sameDraft(base, { ...base, aliases: 'MGCL, Lib' }), false);
  assert.equal(sameDraft(base, { ...base, opening_hours: 'Mo-Fr 08:00-20:00' }), false);

  const metaEdit = { ...base, opening_hours: 'Mo-Fr 08:00-20:00', aliases: 'MGCL, Lib', name_hi: 'पुस्तकालय' };
  const { result } = reviewPlace(metaEdit, [library]);
  assert.ok(result);
  const problem = new URL(result.url).searchParams.get('problem');
  assert.equal(problem, 'Its hours, nicknames or Hindi name are wrong');
  assert.match(result.details, /Hindi name: पुस्तकालय/);
  assert.match(result.details, /Nicknames: MGCL, Lib/);
  assert.match(result.details, /Opening hours: Mo-Fr 08:00-20:00/);

  // Clearing optional fields removes them from GeoJSON and notes removal in details.
  const cleared = reviewPlace({ ...base, aliases: '', opening_hours: '' }, [library]).result!;
  const clearedProps = JSON.parse(cleared.snippet).properties;
  assert.equal('aliases' in clearedProps, false);
  assert.equal('opening_hours' in clearedProps, false);
  assert.match(cleared.details, /Nicknames: \(removed\)/);
  assert.match(cleared.details, /Opening hours: \(removed\)/);

  const template = readFileSync(new URL('../.github/ISSUE_TEMPLATE/place.yml', import.meta.url), 'utf8');
  for (const label of [
    "It's missing",
    "It's in the wrong spot",
    'Its name or category is wrong',
    'Its hours, nicknames or Hindi name are wrong',
  ]) {
    assert.ok(template.includes(`- ${label}`), `Missing option in place.yml: ${label}`);
  }
});

test('old v2 drafts without the new fields restore cleanly and keep existing place metadata', () => {
  const libWithHindi: Place = {
    ...library,
    properties: { ...library.properties, name_hi: 'केन्द्रीय पुस्तकालय' },
  };
  const oldCorrection = {
    original: 'library',
    name: 'Central Library Annex',
    id: 'library',
    category: 'academic',
    source: 'visit',
    osm: 'way/123',
    confirmed: true,
    pin: [77.895, 29.866],
  };
  const restored = restoreDraft(JSON.stringify(oldCorrection), [libWithHindi]);
  assert.deepEqual(restored, {
    ...oldCorrection,
    name_hi: 'केन्द्रीय पुस्तकालय',
    aliases: 'MGCL',
    opening_hours: '24/7',
  });

  const db = memoryStorage();
  db.setItem(storageKey, JSON.stringify([oldCorrection]));
  assert.deepEqual(openDrafts([libWithHindi], () => db).get('library'), restored);

  const oldNew = { ...oldCorrection, original: '', id: 'new-place', name: 'New Place' };
  assert.deepEqual(restoreDraft(JSON.stringify(oldNew), [libWithHindi]), {
    ...oldNew,
    name_hi: '',
    aliases: '',
    opening_hours: '',
  });
  assert.equal(restoreDraft(JSON.stringify({ ...oldNew, aliases: 123 }), []), null);
});
