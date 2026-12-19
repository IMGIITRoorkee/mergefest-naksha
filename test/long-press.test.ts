import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLongPress, type ScreenPoint } from '../src/long-press.ts';

function setUp({ onDot = false } = {}) {
  const pressed: ScreenPoint[] = [];
  let pending: (() => void) | undefined;
  const longPress = createLongPress({
    canStart: () => !onDot,
    onLongPress: (point) => pressed.push(point),
    setTimer: (run) => (pending = run),
    clearTimer: () => (pending = undefined),
  });
  const wait = () => {
    const run = pending;
    pending = undefined;
    run?.();
  };
  return { longPress, pressed, wait };
}

test('one finger held still drops a pin where it pressed', () => {
  const { longPress, pressed, wait } = setUp();
  longPress.touchStart([{ x: 100, y: 200 }]);
  longPress.touchMove([{ x: 104, y: 203 }]);
  wait();
  assert.deepEqual(pressed, [{ x: 100, y: 200 }]);
});

test('panning cancels it', () => {
  const { longPress, pressed, wait } = setUp();
  longPress.touchStart([{ x: 100, y: 200 }]);
  longPress.touchMove([{ x: 100, y: 215 }]);
  wait();
  assert.deepEqual(pressed, []);
});

test('a second finger for a pinch cancels it', () => {
  const { longPress, pressed, wait } = setUp();
  longPress.touchStart([{ x: 100, y: 200 }]);
  longPress.touchStart([{ x: 100, y: 200 }, { x: 180, y: 260 }]);
  wait();
  longPress.touchMove([{ x: 100, y: 200 }]);
  wait();
  assert.deepEqual(pressed, []);
});

test('a tap that lifts early, or the map starting to move, cancels it', () => {
  const { longPress, pressed, wait } = setUp();
  longPress.touchStart([{ x: 100, y: 200 }]);
  longPress.cancel();
  wait();
  assert.deepEqual(pressed, []);
});

test('pressing on a place dot never starts one', () => {
  const { longPress, pressed, wait } = setUp({ onDot: true });
  longPress.touchStart([{ x: 100, y: 200 }]);
  wait();
  assert.deepEqual(pressed, []);
});
