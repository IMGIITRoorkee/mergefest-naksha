import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenedPlace } from '../src/opened-place.ts';
import type { Place } from '../src/places.ts';

function place(id: string): Place {
  return {
    type: 'Feature',
    properties: { id, name: id, category: 'landmark' },
    geometry: { type: 'Point', coordinates: [77.8965, 29.8649] },
  };
}
const hall = place('convocation-hall');
const library = place('central-library');

// What switching the language does: draws the open place again in a new popup.
function switchLanguage(opened: OpenedPlace<string>, popup: string): void {
  const { place, popup: old } = opened;
  if (!place || !old) return;
  opened.closed(old);
  opened.opened(popup, place);
}

test('switching the language draws an open place again', () => {
  const opened = new OpenedPlace<string>();
  opened.opened('popup 1', hall);
  switchLanguage(opened, 'popup 2');
  assert.equal(opened.popup, 'popup 2');
  assert.equal(opened.place, hall);
});

test('switching the language leaves a closed place closed', () => {
  const opened = new OpenedPlace<string>();
  opened.opened('popup 1', hall);
  // By its ×, by dropping a pin or by going back: they all close the popup.
  assert.equal(opened.closed('popup 1'), true);
  assert.equal(opened.place, undefined);
  switchLanguage(opened, 'popup 2');
  assert.equal(opened.popup, undefined);
});

test('an old popup closing late does not clear the place opened after it', () => {
  const opened = new OpenedPlace<string>();
  opened.opened('popup 1', hall);
  opened.opened('popup 2', library);
  assert.equal(opened.closed('popup 1'), false);
  assert.equal(opened.place, library);
});
