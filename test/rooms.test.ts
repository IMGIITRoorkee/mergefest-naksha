import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { checkIndoor } from '../scripts/indoor.ts';
import { findRooms, roomQuery, type Indoor } from '../src/rooms.ts';

const fixture: Indoor = JSON.parse(readFileSync('test/fixtures/sample-hall.json', 'utf8'));

test('check floor references, outline, unique IDs, signs and survey dates', () => {
  assert.deepEqual(checkIndoor(fixture), []);
  const data = structuredClone(fixture);
  data.floors.g!.checked = '2026-02-29';
  data.rooms[0]!.floor = 'attic';
  data.rooms[1]!.at = [1, 1];
  data.rooms.push({ ...data.rooms[2]!, id: 'other' });
  data.rooms.push({ ...data.rooms[2]!, label: 'other' });
  const errors = checkIndoor(data);
  assert.equal(errors.filter(error => error.includes('duplicate')).length, 2);
  for (const message of ['unknown floor', 'outside building', 'survey date']) {
    assert.ok(errors.some(error => error.includes(message)));
  }
});

test('room searches prefer exact labels and aliases and cap suggestions at three', () => {
  const index = ['1010', '1011', '1012', '101'].map(label => ({
    label, id: label, aliases: ['Demo ' + label], name: 'Sample Hall', building: 'sample', floorLabel: 'First',
  }));
  assert.equal(roomQuery('LHC'), false);
  assert.deepEqual(findRooms(index, 'room 101').map(r => r.id), ['101', '1010', '1011']);
  assert.equal(findRooms(index, 'demo101')[0]?.id, '101');
  assert.deepEqual(findRooms(index, 'room'), []);
});

test('the survey needs each facility on each floor', () => {
  const data = structuredClone(fixture);
  data.floors.first!.facilities = data.floors.first!.facilities.filter(f => f.kind !== 'lift');
  assert.deepEqual(checkIndoor(data), ['first: missing lift']);
});

test('building names and aliases qualify room labels and aliases', () => {
  const hall = {
    building: 'lecture-hall-complex', name: 'New Lecture Hall Complex', buildingAliases: ['LHC'],
    floorLabel: 'First', id: '101', label: '101', aliases: ['Lab 1'],
  };
  const other = { ...hall, building: 'other', name: 'Other Hall', buildingAliases: [] };
  for (const query of ['LHC 101', 'new lecture hall complex room 101', 'L.H.C. Lab 1', 'lhc101']) {
    assert.deepEqual(findRooms([other, hall], query), [hall]);
  }
  assert.deepEqual(findRooms([hall], 'LHC'), []);
  assert.deepEqual(findRooms([hall], 'room LHC'), []);
});

test('absent facilities must be explicit and cannot also be drawn', () => {
  const data = structuredClone(fixture);
  const floor = data.floors.first!;
  floor.facilities = floor.facilities.filter(f => f.kind === 'stairs');
  floor.absent = ['lift', 'toilet'];
  assert.deepEqual(checkIndoor(data), []);
  floor.facilities.push({ kind: 'lift', label: 'Lift', at: [45, 75] });
  assert.ok(checkIndoor(data).includes('first: lift is both present and absent'));
});

test('an upstairs room must refer to an entrance facility in the building', () => {
  const data = structuredClone(fixture);
  data.rooms[1]!.entrance = 'Stairs';
  assert.ok(checkIndoor(data).includes('b: unknown entrance Stairs'));
});
