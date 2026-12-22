import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { plainBackground } from '../src/basemap.ts';
import { drawWithFallback } from '../src/print-fallback.ts';

/** Draws `full` the given way, and anything else straight away. Keeps the order things happened in. */
function setUp(drawFull: () => Promise<string>) {
  const steps: string[] = [];
  const draw = (style: string) => {
    steps.push(style);
    return style === 'full' ? drawFull() : Promise.resolve(`${style} drawing`);
  };
  const print = () => drawWithFallback(draw, 'full', 'plain', () => steps.push('note'));
  return { steps, print };
}

test('prints the full background when it loads', async () => {
  const { steps, print } = setUp(async () => 'full drawing');
  assert.equal(await print(), 'full drawing');
  assert.deepEqual(steps, ['full']);
});

test('prints the plain background, with a note, when the full one fails', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { steps, print } = setUp(async () => { throw new Error('no tiles'); });
  assert.equal(await print(), 'plain drawing');
  // The note comes first, as it changes the size left for the map.
  assert.deepEqual(steps, ['full', 'note', 'plain']);
});

test('waits for a slow background', async () => {
  let finish!: (drawing: string) => void;
  const { steps, print } = setUp(() => new Promise((resolve) => (finish = resolve)));
  const printed = print();
  await setImmediate();
  assert.deepEqual(steps, ['full']);
  finish('full drawing');
  assert.equal(await printed, 'full drawing');
  assert.deepEqual(steps, ['full']);
});

test('fails when not even the plain background can be drawn', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const draw = async () => { throw new Error('no WebGL'); };
  await assert.rejects(drawWithFallback(draw, 'full', 'plain', () => {}), /no WebGL/);
});

test('the plain background downloads nothing', () => {
  assert.doesNotMatch(JSON.stringify(plainBackground()), /https?:|\.pbf|glyphs|sprite/);
});
