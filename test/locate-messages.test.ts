import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateErrorMessage, OFF_CAMPUS_MESSAGE } from '../src/locate-messages.ts';

test('each way a location request can fail has its own clear message', () => {
  assert.match(locateErrorMessage(1, true), /blocked/);
  assert.match(locateErrorMessage(2, true), /isn't available/);
  assert.match(locateErrorMessage(3, true), /too long/);
  assert.match(locateErrorMessage(99, true), /Couldn't find/);
});

test('a page that is not https explains why location does not work', () => {
  assert.match(locateErrorMessage(1, false), /https/);
});

test('being off campus gets its own message', () => {
  assert.match(OFF_CAMPUS_MESSAGE, /not on campus/);
});
