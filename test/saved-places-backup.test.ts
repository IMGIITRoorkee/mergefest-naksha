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
import { NOTE_LENGTH } from '../src/my-rooms.ts';
import { openNamedPlaceLists, openSavedPlaces, openSavedRooms } from '../src/saved-places.ts';
import { en } from '../src/text-en.ts';
import { hi } from '../src/text-hi.ts';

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
    importedRooms: 0,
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
    importedRooms: 0,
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
    importedRooms: 0,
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
    importedRooms: 0,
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
    importedRooms: 0,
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
    importedRooms: 0,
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

test('exports and imports saved rooms with notes, keeping version 1 and omitting rooms when empty', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const rooms = openSavedRooms(identity, () => storage)!;

  const emptyBackup = exportSavedBackup(saved, lists, new Date('2026-12-26T10:00:00.000Z'), rooms);
  assert.equal('rooms' in emptyBackup, false);

  rooms.save({ building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'A.P.J. Abdul Kalam Block' });
  rooms.setNote({ building: 'apj-abdul-kalam-block', id: '004' }, 'Maths, Mon and Wed 9 am');

  const backup = exportSavedBackup(saved, lists, new Date('2026-12-26T10:00:00.000Z'), rooms);
  assert.equal(backup.version, BACKUP_VERSION);
  assert.deepEqual(backup.starred, []);
  assert.deepEqual(backup.lists, []);
  assert.deepEqual(backup.rooms, [
    {
      building: 'apj-abdul-kalam-block',
      id: '004',
      label: '004',
      name: 'A.P.J. Abdul Kalam Block',
      note: 'Maths, Mon and Wed 9 am',
    },
  ]);

  const targetStorage = memoryStorage();
  const targetSaved = openSavedPlaces(identity, () => targetStorage)!;
  const targetLists = openNamedPlaceLists(identity, () => targetStorage);
  const targetRooms = openSavedRooms(identity, () => targetStorage)!;

  const result = importSavedBackup(JSON.stringify(backup), identity, targetSaved, targetLists, targetRooms);
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 1 saved room.',
    importedStars: 0,
    importedLists: 0,
    importedRooms: 1,
    skipped: 0,
  });
  assert.deepEqual(targetRooms.all(), backup.rooms);
});

test('keeps legacy backups without rooms compatible and leaves existing rooms untouched', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const rooms = openSavedRooms(identity, () => storage)!;
  rooms.save({ building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'A.P.J. Abdul Kalam Block' });
  rooms.setNote({ building: 'apj-abdul-kalam-block', id: '004' }, 'Physics');

  const legacy = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-23T10:00:00.000Z',
    starred: ['central-library'],
    lists: [{ name: 'Study', placeIds: ['central-library'] }],
  });
  const result = importSavedBackup(legacy, identity, saved, lists, rooms);
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 1 list and 1 starred place.',
    importedStars: 1,
    importedLists: 1,
    importedRooms: 0,
    skipped: 0,
  });
  assert.deepEqual(rooms.all(), [
    { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'A.P.J. Abdul Kalam Block', note: 'Physics' },
  ]);
});

test('resolves retired building IDs, deduplicates rooms, and retains rooms for removed buildings', () => {
  const active = new Set(['apj-abdul-kalam-block']);
  const retired = { 'old-apj': 'apj-abdul-kalam-block', 'demolished-hall': { reason: 'Closed' } };
  const resolve = (id: string) => resolvePlaceId(id, active, retired);
  const storage = memoryStorage();
  const saved = openSavedPlaces(resolve, () => storage)!;
  const lists = openNamedPlaceLists(resolve, () => storage);
  const rooms = openSavedRooms(resolve, () => storage)!;

  const raw = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-26T10:00:00.000Z',
    starred: [],
    lists: [],
    rooms: [
      { building: 'old-apj', id: '004', label: '004', name: 'Old APJ', note: '' },
      { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'APJ', note: 'Maths' },
      { building: 'demolished-hall', id: '101', label: '101', name: 'Demolished Hall', note: 'Old lab' },
    ],
  });

  const result = importSavedBackup(
    raw,
    { resolveStar: resolve, resolveList: resolve, resolveRoom: resolve },
    saved,
    lists,
    rooms,
  );
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 2 saved rooms.',
    importedStars: 0,
    importedLists: 0,
    importedRooms: 2,
    skipped: 0,
  });
  assert.deepEqual(rooms.all(), [
    { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'Old APJ', note: 'Maths' },
    { building: 'demolished-hall', id: '101', label: '101', name: 'Demolished Hall', note: 'Old lab' },
  ]);
});

test('merges room notes non-destructively and trims/clamps notes to NOTE_LENGTH', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const rooms = openSavedRooms(identity, () => storage)!;

  rooms.save({ building: 'apj-abdul-kalam-block', id: '003', label: '003', name: 'APJ' });
  rooms.setNote({ building: 'apj-abdul-kalam-block', id: '003' }, 'Keep this note');
  rooms.save({ building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'APJ' });

  const longNote = `  ${'a'.repeat(NOTE_LENGTH + 20)}  `;
  const raw = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '2026-12-26T10:00:00.000Z',
    starred: [],
    lists: [],
    rooms: [
      { building: 'apj-abdul-kalam-block', id: '003', label: '003', name: 'APJ', note: 'Backup overwrite' },
      { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'APJ', note: '  Filled note  ' },
      { building: 'apj-abdul-kalam-block', id: '005', label: '', name: '  APJ  ', note: longNote },
    ],
  });

  const result = importSavedBackup(raw, identity, saved, lists, rooms);
  assert.deepEqual(inWords(result), {
    ok: true,
    message: 'Imported 1 saved room and 1 room note.',
    importedStars: 0,
    importedLists: 0,
    importedRooms: 1,
    skipped: 0,
  });
  assert.deepEqual(rooms.all(), [
    { building: 'apj-abdul-kalam-block', id: '003', label: '003', name: 'APJ', note: 'Keep this note' },
    { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'APJ', note: 'Filled note' },
    { building: 'apj-abdul-kalam-block', id: '005', label: '005', name: 'APJ', note: 'a'.repeat(NOTE_LENGTH) },
  ]);
});

test('rejects malformed rooms without writing any stars, lists, or rooms', () => {
  const storage = memoryStorage();
  const saved = openSavedPlaces(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const rooms = openSavedRooms(identity, () => storage)!;

  const badPayloads = [
    { version: BACKUP_VERSION, exportedAt: '', starred: ['central-library'], lists: [{ name: 'Valid', placeIds: ['sbi'] }], rooms: 'not-an-array' },
    { version: BACKUP_VERSION, exportedAt: '', starred: ['central-library'], lists: [], rooms: [null] },
    { version: BACKUP_VERSION, exportedAt: '', starred: ['central-library'], lists: [], rooms: [{ building: 'apj', id: '004', label: '004', name: 'APJ', note: 123 }] },
  ];

  for (const payload of badPayloads) {
    assert.deepEqual(inWords(importSavedBackup(JSON.stringify(payload), identity, saved, lists, rooms)), {
      ok: false,
      error: "This file isn't a valid Naksha backup.",
    });
  }
  assert.deepEqual(saved.list().starred, []);
  assert.deepEqual(lists.all(), []);
  assert.deepEqual(rooms.all(), []);
});

test('reports clearly when localStorage is blocked and backup contains saved rooms', () => {
  const memLists = openNamedPlaceLists(identity, blocked);
  const room = { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'APJ', note: 'Maths' };

  const roomsOnly = JSON.stringify({ version: BACKUP_VERSION, exportedAt: '', starred: [], lists: [], rooms: [room] });
  assert.deepEqual(inWords(importSavedBackup(roomsOnly, identity, undefined, memLists, undefined)), {
    ok: true,
    message: "Saved rooms couldn't be saved in this browser.",
    importedStars: 0,
    importedLists: 0,
    importedRooms: 0,
    skipped: 0,
  });

  const starsAndRooms = JSON.stringify({ version: BACKUP_VERSION, exportedAt: '', starred: ['central-library'], lists: [], rooms: [room] });
  assert.deepEqual(inWords(importSavedBackup(starsAndRooms, identity, undefined, memLists, undefined)), {
    ok: true,
    message: "Starred places and saved rooms couldn't be saved in this browser.",
    importedStars: 0,
    importedLists: 0,
    importedRooms: 0,
    skipped: 0,
  });

  const listsAndRooms = JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: '',
    starred: [],
    lists: [{ name: 'Session list', placeIds: ['sbi'] }],
    rooms: [room],
  });
  assert.deepEqual(inWords(importSavedBackup(listsAndRooms, identity, undefined, memLists, undefined)), {
    ok: true,
    message: "Imported 1 list. Saved rooms couldn't be saved in this browser.",
    importedStars: 0,
    importedLists: 1,
    importedRooms: 0,
    skipped: 0,
  });
});

test('counts only persisted rooms and notes when storage fills during import', () => {
  const storage = memoryStorage();
  const rooms = openSavedRooms(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const room = { building: 'apj', id: '004', label: '004', name: 'APJ' };
  rooms.save(room);
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (value.includes('Maths')) throw new DOMException('Full', 'QuotaExceededError');
    write(key, value);
  };
  const first = { ...room, id: '005', label: '005', note: 'Lab' };
  const raw = JSON.stringify({
    version: BACKUP_VERSION, exportedAt: '', starred: [], lists: [],
    rooms: [first, { ...room, note: 'Maths' }, { ...room, id: '006', note: 'Maths' }],
  });
  const result = importSavedBackup(raw, identity, undefined, lists, rooms);
  assert.ok(result.ok);
  assert.equal(result.importedRooms, 1);
  assert.equal(result.message(en), "Imported 1 saved room. Some rooms or notes couldn't be saved in this browser.");
  assert.deepEqual(rooms.all(), [{ ...room, note: '' }, first]);

  const retry = importSavedBackup(raw, identity, undefined, lists, rooms);
  assert.ok(retry.ok);
  assert.equal(retry.importedRooms, 0);
  assert.equal(retry.message(en), "Some rooms or notes couldn't be saved in this browser.");
});

test('an empty backup note overrides the note remembered after removal', () => {
  const storage = memoryStorage();
  const rooms = openSavedRooms(identity, () => storage)!;
  const lists = openNamedPlaceLists(identity, () => storage);
  const room = { building: 'apj', id: '004', label: '004', name: 'APJ', note: '' };
  rooms.save(room);
  rooms.setNote(room, 'Old note');
  rooms.remove(room);
  const raw = JSON.stringify({ version: BACKUP_VERSION, exportedAt: '', starred: [], lists: [], rooms: [room] });
  const result = importSavedBackup(raw, identity, undefined, lists, rooms);
  assert.ok(result.ok);
  assert.equal(result.importedRooms, 1);
  assert.deepEqual(rooms.all(), [room]);
});

test('the messages about saved rooms and notes are also in Hindi', () => {
  const room = { building: 'apj', id: '004', label: '004', name: 'APJ', note: '' };
  const raw = JSON.stringify({
    version: BACKUP_VERSION, exportedAt: '', starred: [], lists: [{ name: 'Study', placeIds: ['sbi'] }],
    rooms: [{ ...room, note: 'Maths' }, { ...room, id: '005' }],
  });
  const storage = memoryStorage();
  const rooms = openSavedRooms(identity, () => storage)!;
  rooms.save(room);
  const result = importSavedBackup(raw, identity, undefined, openNamedPlaceLists(identity, () => storage), rooms);
  assert.ok(result.ok);
  assert.equal(result.message(en), 'Imported 1 list, 1 saved room and 1 room note.');
  assert.equal(result.message(hi), 'बैकअप से लाया गया: 1 सूची, 1 कमरा और 1 कमरे का नोट।');

  const noStorage = importSavedBackup(raw, identity, undefined, openNamedPlaceLists(identity, blocked), undefined);
  assert.ok(noStorage.ok);
  assert.equal(noStorage.message(hi), 'बैकअप से लाया गया: 1 सूची। कमरे इस ब्राउज़र में सहेजे नहीं जा सके।');
});
