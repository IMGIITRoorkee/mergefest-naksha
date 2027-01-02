import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaceId } from '../src/place-ids.ts';
import { openNamedPlaceLists, openSavedPlaces, type NamedPlaceLists } from '../src/saved-places.ts';
import type { Line } from '../src/text.ts';
import { en } from '../src/text-en.ts';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function create(lists: NamedPlaceLists, name: string) {
  const result = lists.create(name);
  assert.ok('list' in result);
  return result.list;
}

const identity = (id: string) => id;
const blocked = (): never => {
  throw new DOMException('Blocked', 'SecurityError');
};

test('validates trimmed names on creation and renaming', () => {
  const storage = memoryStorage();
  const lists = openNamedPlaceLists(identity, () => storage);
  assert.equal((lists.create('   ') as { error: Line }).error(en), 'Enter a list name.');
  const classes = create(lists, ' Classes ');
  const sports = create(lists, 'Sports');
  assert.equal(classes.name, 'Classes');
  assert.ok('error' in lists.create('classes'));
  assert.ok('error' in lists.rename(sports.id, ' CLASSES '));
  assert.ok('error' in lists.rename(classes.id, ' '));
  assert.ok('list' in lists.rename(classes.id, ' classes '));
  assert.deepEqual(lists.all().map((list) => list.name), ['classes', 'Sports']);
});

test('saving, renaming and removing list membership leaves other lists and stars intact', () => {
  const storage = memoryStorage();
  const lists = openNamedPlaceLists(identity, () => storage);
  const stars = openSavedPlaces(identity, () => storage)!;
  const classes = create(lists, 'Classes');
  const sports = create(lists, 'Sports');
  stars.toggleStar('pool');
  lists.setMembership(classes.id, 'pool', true);
  lists.setMembership(sports.id, 'pool', true);
  lists.setMembership(sports.id, 'pool', true);

  const reloaded = openNamedPlaceLists(identity, () => storage);
  assert.deepEqual(reloaded.all().map((list) => list.placeIds), [['pool'], ['pool']]);
  reloaded.setMembership(classes.id, 'pool', false);
  assert.deepEqual(lists.all().map((list) => list.placeIds), [[], ['pool']]);
  assert.ok('list' in reloaded.rename(sports.id, 'Training'));
  stars.opened('pool');
  reloaded.remove(classes.id);
  assert.deepEqual(lists.all(), [{ id: sports.id, name: 'Training', placeIds: ['pool'] }]);
  assert.deepEqual(stars.list(), { starred: ['pool'], recent: [] });
});

test('lists resolve renamed places, deduplicate aliases and skip missing places', () => {
  const storage = memoryStorage();
  const before = openNamedPlaceLists(identity, () => storage);
  const list = create(before, 'Classes');
  for (const id of ['old-library', 'demolished', 'library', 'missing']) before.setMembership(list.id, id, true);

  const active = new Set(['library']);
  const retired = { 'old-library': 'library', demolished: { reason: 'Gone' } };
  const lists = openNamedPlaceLists((id) => resolvePlaceId(id, active, retired), () => storage);
  assert.deepEqual(lists.all()[0]?.placeIds, ['library']);
  lists.setMembership(list.id, 'old-library', false);
  assert.deepEqual(lists.all()[0]?.placeIds, []);
});

test('continues in memory when storage is blocked from the start', () => {
  const lists = openNamedPlaceLists(identity, blocked);
  const list = create(lists, 'Sports');
  lists.setMembership(list.id, 'pool', true);
  assert.deepEqual(lists.all(), [{ ...list, placeIds: ['pool'] }]);
  assert.deepEqual(openNamedPlaceLists(identity, blocked).all(), []);
});

test('keeps persisted lists and uses session edits when writes fail', () => {
  const storage = memoryStorage();
  let full = false;
  const lists = openNamedPlaceLists(identity, () => ({
    getItem: storage.getItem,
    setItem(key, value) {
      if (full) blocked();
      storage.setItem(key, value);
    },
  }));
  const list = create(lists, 'Classes');
  full = true;
  lists.setMembership(list.id, 'library', true);
  lists.rename(list.id, 'Study');
  assert.deepEqual(lists.all(), [{ id: list.id, name: 'Study', placeIds: ['library'] }]);
  assert.deepEqual(openNamedPlaceLists(identity, () => storage).all(), [list]);
});

test('saving a shared list never changes a list with the same name', () => {
  const storage = memoryStorage();
  const lists = openNamedPlaceLists(identity, () => storage);
  const mine = create(lists, 'First week');
  lists.setMembership(mine.id, 'pool', true);
  const before = lists.all()[0];

  assert.equal(lists.findCopy('first week', ['library', 'sbi']), undefined);
  const second = lists.saveCopy('first week', ['library', 'sbi']);
  const third = lists.saveCopy('First week', ['sbi']);
  assert.deepEqual([second.name, third.name], ['first week (2)', 'First week (3)']);
  assert.deepEqual(openNamedPlaceLists(identity, () => storage).all(), [before, second, third]);
});

test('a shared list is saved once, whatever the order of its places', () => {
  const lists = openNamedPlaceLists(identity, blocked);
  assert.equal(lists.findCopy('Trip', ['library', 'sbi']), undefined);
  assert.deepEqual(lists.all(), []);
  const saved = lists.saveCopy('Trip', ['library', 'sbi']);
  assert.deepEqual(lists.findCopy('trip', ['sbi', 'library']), saved);
  assert.deepEqual(lists.saveCopy('Trip', ['sbi', 'library']), saved);
  assert.equal(lists.findCopy('Trip', ['library']), undefined);
  assert.deepEqual(lists.all(), [saved]);
});
