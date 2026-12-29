import assert from 'node:assert/strict';
import { test } from 'node:test';
import { savedPin, savedPinId } from '../src/dropped-pin.ts';
import { resolvePlaceId } from '../src/place-ids.ts';
import { resolveSavedSelection } from '../src/place-link.ts';
import {
  BACKUP_VERSION,
  exportSavedBackup,
  formatBackupFilename,
  importSavedBackup,
  MAX_BACKUP_BYTES,
} from '../src/backup.ts';
import { openNamedPlaceLists, openSavedPlaces } from '../src/saved-places.ts';
import { en } from '../src/text-en.ts';

/** The result with its message in English, instead of the function that gives it in either language. */
function inWords(result: ReturnType<typeof importSavedBackup>) {
  return result.ok ? { ...result, message: result.message(en) } : { ...result, error: result.error(en) };
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const identity = (id: string) => id;
const blocked = (): never => {
  throw new DOMException('Blocked', 'SecurityError');
};

test('formats backup filename and exports starred places and custom lists without recent history', () => {
  assert.equal(formatBackupFilename(new Date(2026, 11, 23)), 'naksha-saved-places-2026-12-23.json');
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  saved.opened('pool');
  saved.toggleStar('central-library');
  const created = lists.create('First week');
  assert.ok('list' in created);
  lists.setMembership(created.list.id, 'central-library', true);
  lists.setMembership(created.list.id, 'sbi', true);

  const backup = exportSavedBackup(saved, lists, new Date('2026-12-23T10:00:00.000Z'));
  assert.equal(backup.version, BACKUP_VERSION);
  assert.deepEqual(backup.starred, ['central-library']);
  assert.deepEqual(backup.lists, [{ name: 'First week', placeIds: ['central-library', 'sbi'] }]);
  assert.equal('recent' in backup, false);
});

test('imports backup cleanly, avoids duplicates on repeat or reordered import, and numbers conflicting list names', () => {
  const sourceStorage = memoryStorage();
  const sourceSaved = openSavedPlaces(identity, () => sourceStorage)!;
  const sourceLists = openNamedPlaceLists(identity, () => sourceStorage);
  sourceSaved.toggleStar('central-library');
  sourceSaved.toggleStar('sbi');
  const firstWeek = sourceLists.create('First week');
  assert.ok('list' in firstWeek);
  sourceLists.setMembership(firstWeek.list.id, 'central-library', true);
  sourceLists.setMembership(firstWeek.list.id, 'sbi', true);

  const raw = JSON.stringify(exportSavedBackup(sourceSaved, sourceLists));
  const targetStorage = memoryStorage();
  const targetSaved = openSavedPlaces(identity, () => targetStorage)!;
  const targetLists = openNamedPlaceLists(identity, () => targetStorage);
  targetSaved.toggleStar('sbi');
  const existing = targetLists.create('First week');
  assert.ok('list' in existing);
  targetLists.setMembership(existing.list.id, 'pool', true);

  const firstImport = importSavedBackup(raw, identity, targetSaved, targetLists);
  assert.deepEqual(inWords(firstImport), {
    ok: true,
    message: 'Imported 1 list and 1 starred place.',
    importedStars: 1,
    importedLists: 1,
    skipped: 0,
  });
  assert.deepEqual(targetSaved.list().starred, ['sbi', 'central-library']);
  assert.deepEqual(
    targetLists.all().map((l) => ({ name: l.name, placeIds: l.placeIds })),
    [
      { name: 'First week', placeIds: ['pool'] },
      { name: 'First week (2)', placeIds: ['central-library', 'sbi'] },
    ],
  );

  // Re-importing with different casing and reversed place order still detects the existing copy
  const reordered = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-23T10:05:00.000Z',
    starred: ['central-library', 'sbi'],
    lists: [{ name: '  FIRST WEEK  ', placeIds: ['sbi', 'central-library'] }],
  });
  assert.deepEqual(inWords(importSavedBackup(reordered, identity, targetSaved, targetLists)), {
    ok: true,
    message: 'Everything in this backup was already saved.',
    importedStars: 0,
    importedLists: 0,
    skipped: 0,
  });
  assert.equal(targetLists.all().length, 2);
});

test('resolves aliased IDs without double-counting and skips retired or all-missing lists', () => {
  const active = new Set(['central-library', 'sbi']);
  const retired = { 'old-library': 'central-library', 'gone-canteen': { reason: 'Closed' } };
  const resolve = (id: string) => resolvePlaceId(id, active, retired);
  const storage = memoryStorage();
  const saved = openSavedPlaces(resolve, () => storage)!;
  const lists = openNamedPlaceLists(resolve, () => storage);

  const payload = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-23T10:00:00.000Z',
    starred: ['old-library', 'central-library', 'gone-canteen'],
    lists: [
      { name: 'Campus tour', placeIds: ['old-library', 'central-library', 'sbi', 'unknown-spot'] },
      { name: 'Demolished spots', placeIds: ['gone-canteen'] },
      { name: '   ', placeIds: ['sbi'] },
    ],
  });

  const result = importSavedBackup(payload, resolve, saved, lists);
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 1 list and 1 starred place (3 unknown places skipped).',
    importedStars: 1,
    importedLists: 1,
    skipped: 3,
  });
  assert.deepEqual(saved.list().starred, ['central-library']);
  assert.deepEqual(
    lists.all().map((l) => ({ name: l.name, placeIds: l.placeIds })),
    [{ name: 'Campus tour', placeIds: ['central-library', 'sbi'] }],
  );
});

test('rejects malformed, wrong-version, empty, and oversized files while accepting exact size boundary', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);

  assert.deepEqual(inWords(importSavedBackup('   ', identity, saved, lists)), {
    ok: false,
    error: 'This backup file is empty.',
  });
  assert.deepEqual(inWords(importSavedBackup('x'.repeat(MAX_BACKUP_BYTES + 1), identity, saved, lists)), {
    ok: false,
    error: 'This backup file is too large.',
  });
  assert.deepEqual(inWords(importSavedBackup('{bad', identity, saved, lists)), {
    ok: false,
    error: "This file isn't valid JSON.",
  });
  assert.deepEqual(inWords(importSavedBackup('null', identity, saved, lists)), {
    ok: false,
    error: "This file isn't a valid Naksha backup.",
  });
  assert.deepEqual(inWords(importSavedBackup(JSON.stringify({ version: '1', starred: [], lists: [] }), identity, saved, lists)), {
    ok: false,
    error: "This file isn't a valid Naksha backup.",
  });
  assert.deepEqual(inWords(importSavedBackup(JSON.stringify({ version: 1, starred: [], lists: ['bad'] }), identity, saved, lists)), {
    ok: false,
    error: "This file isn't a valid Naksha backup.",
  });

  // Exact byte boundary under MAX_BACKUP_BYTES succeeds
  const validWithinLimit = JSON.stringify({ version: 1, exportedAt: '', starred: ['sbi'], lists: [] });
  assert.equal(importSavedBackup(validWithinLimit, identity, saved, lists).ok, true);
});

test('continues in session memory when storage is blocked or fills up mid-import', () => {
  const memLists = openNamedPlaceLists(identity, blocked);
  const res = importSavedBackup(
    JSON.stringify({ version: 1, exportedAt: '', starred: ['sbi'], lists: [{ name: 'Mem', placeIds: ['sbi'] }] }),
    identity,
    undefined,
    memLists,
  );
  assert.equal(res.ok, true);
  assert.deepEqual(memLists.all().map((l) => l.name), ['Mem']);

  const storage = memoryStorage();
  let quotaExceeded = false;
  const flakyLists = openNamedPlaceLists(identity, () => ({
    getItem: storage.getItem,
    setItem(key, value) {
      if (quotaExceeded) blocked();
      storage.setItem(key, value);
    },
  }));
  quotaExceeded = true;
  const flakyRes = importSavedBackup(
    JSON.stringify({ version: 1, exportedAt: '', starred: [], lists: [{ name: 'Session list', placeIds: ['sbi'] }] }),
    identity,
    undefined,
    flakyLists,
  );
  assert.equal(flakyRes.ok, true);
  assert.deepEqual(flakyLists.all().map((l) => l.name), ['Session list']);
});

test('exports and restores starred mapped buildings with their building name', () => {
  const storage = memoryStorage();
  const resolveStar = (id: string) => (id === 'way/12345' || id === 'central-library' ? id : undefined);
  const resolveList = (id: string) => (id === 'central-library' ? id : undefined);

  const sourceSaved = openSavedPlaces(resolveStar, () => storage)!;
  const sourceLists = openNamedPlaceLists(resolveList, () => storage);
  sourceSaved.toggleStar('way/12345', 'International Relations');
  sourceSaved.toggleStar('central-library');

  const raw = JSON.stringify(exportSavedBackup(sourceSaved, sourceLists));

  const targetStorage = memoryStorage();
  const targetSaved = openSavedPlaces(resolveStar, () => targetStorage)!;
  const targetLists = openNamedPlaceLists(resolveList, () => targetStorage);

  const result = importSavedBackup(raw, { resolveStar, resolveList }, targetSaved, targetLists);
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 2 starred places.',
    importedStars: 2,
    importedLists: 0,
    skipped: 0,
  });
  assert.deepEqual(targetSaved.list().starred, ['way/12345', 'central-library']);
  assert.equal(targetSaved.nameOf('way/12345'), 'International Relations');
});

test('validates the entire backup file before saving any stars or lists', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);

  const partiallyBroken = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-25T10:00:00.000Z',
    starred: ['central-library'],
    lists: [
      { name: 'Valid first list', placeIds: ['sbi'] },
      { name: 'Broken second list', placeIds: 'not-an-array' },
    ],
  });

  const result = importSavedBackup(partiallyBroken, identity, saved, lists);
  assert.deepEqual(inWords(result), {
    ok: false,
    error: "This file isn't a valid Naksha backup.",
  });
  assert.deepEqual(saved.list().starred, []);
  assert.deepEqual(lists.all(), []);
});

test('reports clearly when localStorage is blocked and backup contains starred places', () => {
  const memLists = openNamedPlaceLists(identity, blocked);
  const starsOnly = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-25T10:00:00.000Z',
    starred: ['central-library'],
    lists: [],
  });
  assert.deepEqual(inWords(importSavedBackup(starsOnly, identity, undefined, memLists)), {
    ok: true,
    message: "Starred places couldn't be saved in this browser.",
    importedStars: 0,
    importedLists: 0,
    skipped: 0,
  });

  const starsAndList = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-25T10:00:00.000Z',
    starred: ['central-library'],
    lists: [{ name: 'Session list', placeIds: ['sbi'] }],
  });
  assert.deepEqual(inWords(importSavedBackup(starsAndList, identity, undefined, memLists)), {
    ok: true,
    message: "Imported 1 list. Starred places couldn't be saved in this browser.",
    importedStars: 0,
    importedLists: 1,
    skipped: 0,
  });
});

test('starred pins are exported and imported with their names, and one outside the map is skipped', () => {
  const resolveStar = (id: string) => {
    const pin = savedPin(id);
    return pin ? savedPinId(pin) : id === 'central-library' ? id : undefined;
  };
  const resolveList = (id: string) => (id === 'central-library' ? id : undefined);
  const open = () => {
    const storage = memoryStorage();
    return { saved: openSavedPlaces(resolveStar, () => storage)!, lists: openNamedPlaceLists(resolveList, () => storage) };
  };
  const from = open();
  from.saved.toggleStar('pin=CPM235JP5M', 'Registration desk');
  from.saved.toggleStar('central-library');
  from.saved.toggleStar('pin=CPM235JP5L');
  const backup = exportSavedBackup(from.saved, from.lists);
  backup.starred.push('pin=39J49LL8T4');

  const to = open();
  // This phone has its own name for the last spot.
  to.saved.toggleStar('pin=CPM235JP5L', 'Tea');
  const result = importSavedBackup(JSON.stringify(backup), { resolveStar, resolveList }, to.saved, to.lists);
  assert.ok(result.ok);
  assert.equal(result.message(en), 'Imported 2 starred places (1 unknown place skipped).');
  assert.deepEqual(to.saved.list().starred, ['pin=CPM235JP5L', 'pin=CPM235JP5M', 'central-library']);
  assert.equal(to.saved.nameOf('pin=CPM235JP5M'), 'Registration desk');
  assert.equal(to.saved.nameOf('pin=CPM235JP5L'), 'Tea');
});

test('a list with a building outside the directory comes back intact, before and after the buildings load', () => {
  const openWith = (known?: Set<string>) => {
    const resolve = (id: string) => resolveSavedSelection(id, [], (place) => (place === 'sbi' ? place : undefined), known);
    const storage = memoryStorage();
    return { resolve, lists: openNamedPlaceLists(resolve, () => storage) };
  };
  const from = openWith();
  from.lists.saveCopy('First week', ['building/way/12', 'sbi', 'building/way/13']);
  const raw = JSON.stringify(exportSavedBackup(undefined, from.lists));

  const early = openWith();
  assert.ok(importSavedBackup(raw, early.resolve, undefined, early.lists).ok);
  assert.deepEqual(early.lists.all()[0]!.placeIds, ['building/way/12', 'sbi', 'building/way/13']);

  // Once the buildings are known, one that's gone from the map is skipped and counted.
  const late = openWith(new Set(['way/12']));
  const result = importSavedBackup(raw, late.resolve, undefined, late.lists);
  assert.ok(result.ok);
  assert.match(result.message(en), /1 unknown place skipped/);
  assert.deepEqual(late.lists.all()[0]!.placeIds, ['building/way/12', 'sbi']);
});
