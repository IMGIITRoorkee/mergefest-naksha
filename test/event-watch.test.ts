import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchEvents } from '../src/event-watch.ts';
import type { CampusEvent } from '../src/events.ts';

// Made-up events.
const quiz: CampusEvent = {
  id: 'quiz',
  title: 'Made-up quiz',
  place: 'central-library',
  start: '2026-12-20T18:00+05:30',
  end: '2026-12-20T20:00+05:30',
};
const show: CampusEvent = {
  id: 'show',
  title: 'Made-up show',
  place: 'convocation-hall',
  start: '2026-12-21T19:00+05:30',
  end: '2026-12-21T21:00+05:30',
};
const MINUTE = 60_000;
const at = (iso: string) => Date.parse(iso);

test('says what is on at each place today', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T17:00+05:30') });
  const watch = watchEvents([quiz, show], null, () => {});
  assert.deepEqual(watch.at('central-library'), [quiz]);
  assert.equal(watch.at('convocation-hall'), undefined);
});

test('tells the page when an event starts, ends and when the day changes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T17:00+05:30') });
  let changes = 0;
  const watch = watchEvents([quiz, show], null, () => changes++);
  assert.equal(changes, 0);

  t.mock.timers.tick(60 * MINUTE);
  assert.equal(changes, 1);
  assert.deepEqual(watch.at('central-library'), [quiz]);

  t.mock.timers.tick(120 * MINUTE);
  assert.equal(changes, 2);
  assert.equal(watch.at('central-library'), undefined);

  t.mock.timers.tick(240 * MINUTE);
  assert.equal(changes, 3);
  assert.deepEqual(watch.at('convocation-hall'), [show]);
});

test('a previewed day shows that day and never changes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T17:00+05:30') });
  let changes = 0;
  const watch = watchEvents([quiz, show], '2026-12-21', () => changes++);
  t.mock.timers.tick(3 * 24 * 60 * MINUTE);
  assert.equal(changes, 0);
  assert.equal(watch.at('central-library'), undefined);
  assert.deepEqual(watch.at('convocation-hall'), [show]);
});

test('refreshing catches up after the timers were paused', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T19:00+05:30') });
  let changes = 0;
  const watch = watchEvents([quiz], null, () => changes++);
  t.mock.timers.setTime(at('2026-12-20T20:30+05:30'));
  const before = changes;
  watch.refresh();
  assert.equal(changes, before + 1);
  assert.equal(watch.at('central-library'), undefined);
});

test('a previewed time shows events at that instant, overrides previewDay, and pauses live timers', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T17:00+05:30') });
  let changes = 0;
  const watch = watchEvents([quiz, show], '2026-12-20', () => changes++, at('2026-12-21T19:30+05:30'));
  assert.equal(watch.at('central-library'), undefined);
  assert.deepEqual(watch.at('convocation-hall'), [show]);

  t.mock.timers.tick(3 * 24 * 60 * MINUTE);
  assert.equal(changes, 0);
  assert.deepEqual(watch.at('convocation-hall'), [show]);

  // Moving previewTime past show's end hides it.
  watch.setPreviewTime(at('2026-12-21T21:30+05:30'));
  assert.equal(watch.at('convocation-hall'), undefined);

  // Clearing previewTime falls back to previewDay ('2026-12-20').
  watch.setPreviewTime(null);
  assert.deepEqual(watch.at('central-library'), [quiz]);
  assert.equal(watch.at('convocation-hall'), undefined);
});

test('clearing previewTime and previewDay re-arms live timers', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-20T17:00+05:30') });
  let changes = 0;
  const watch = watchEvents([quiz], null, () => changes++, at('2026-12-21T12:00+05:30'));
  assert.equal(watch.at('central-library'), undefined);

  watch.setPreviewTime(null);
  assert.deepEqual(watch.at('central-library'), [quiz]);

  // Advancing past quiz end fires the re-armed live timer.
  t.mock.timers.tick(181 * MINUTE);
  assert.equal(changes >= 1, true);
  assert.equal(watch.at('central-library'), undefined);
});

test('handles a past-midnight event differently for previewTime vs previewDay', (t) => {
  const lateNight: CampusEvent = {
    id: 'late-night',
    title: 'Made-up stargazing',
    place: 'main-building',
    start: '2026-12-20T22:00+05:30',
    end: '2026-12-21T02:00+05:30',
  };
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: at('2026-12-19T12:00+05:30') });

  // Whole-day preview of Dec 21 omits the late-night spillover from Dec 20.
  const dayWatch = watchEvents([lateNight], '2026-12-21', () => {});
  assert.equal(dayWatch.at('main-building'), undefined);

  // Instant preview at 01:00 on Dec 21 still shows the ongoing event.
  const duringWatch = watchEvents([lateNight], '2026-12-21', () => {}, at('2026-12-21T01:00+05:30'));
  assert.deepEqual(duringWatch.at('main-building'), [lateNight]);

  // Instant preview at 03:00 on Dec 21 hides it after it ends.
  duringWatch.setPreviewTime(at('2026-12-21T03:00+05:30'));
  assert.equal(duringWatch.at('main-building'), undefined);
});
