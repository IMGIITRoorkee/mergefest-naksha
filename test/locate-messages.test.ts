import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateErrorMessage, OFF_CAMPUS_MESSAGE } from '../src/locate-messages.ts';
import { en } from '../src/text-en.ts';

test('each way a location request can fail has its own clear message', () => {
  assert.match(locateErrorMessage(1, true)(en), /blocked/);
  assert.match(locateErrorMessage(2, true)(en), /isn't available/);
  assert.match(locateErrorMessage(3, true)(en), /too long/);
  assert.match(locateErrorMessage(99, true)(en), /Couldn't find/);
});

test('a page that is not https explains why location does not work', () => {
  assert.match(locateErrorMessage(1, false)(en), /https/);
});

test('being off campus gets its own message', () => {
  assert.match(OFF_CAMPUS_MESSAGE(en), /not on campus/);
});
