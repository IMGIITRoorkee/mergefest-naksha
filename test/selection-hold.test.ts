import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SelectionHold } from '../src/selection-hold.ts';

/** A browser with an address, and a map that shows the place or pin in it. */
function openMap(...visited: string[]) {
  const history = [...visited];
  const map = { shown: history.at(-1), draws: 0 };
  const hold = new SelectionHold(
    () => {
      map.shown = undefined;
    },
    () => {
      map.shown = history.at(-1);
      map.draws += 1;
    },
  );
  return {
    map,
    hold,
    back: () => {
      history.pop();
      hold.addressChanged();
    },
    follow: (hash: string) => {
      history.push(hash);
      hold.addressChanged();
    },
  };
}

test('Back and links are shown straight away when the editor is closed', () => {
  const { map, back, follow } = openMap('#rajiv-bhawan');
  follow('#central-library');
  assert.equal(map.shown, '#central-library');
  back();
  assert.equal(map.shown, '#rajiv-bhawan');
});

test('Back with the editor open shows the place only once it closes', () => {
  const { map, hold, back } = openMap('#rajiv-bhawan', '');
  hold.start();
  back();
  assert.equal(map.shown, undefined);
  hold.end();
  assert.equal(map.shown, '#rajiv-bhawan');
  assert.equal(map.draws, 1);
});

test('a dropped pin is put away while the editor is open, then comes back', () => {
  const { map, hold } = openMap('#pin=39J49LL8T4');
  assert.equal(map.shown, '#pin=39J49LL8T4');
  hold.start();
  assert.equal(map.shown, undefined);
  hold.end();
  assert.equal(map.shown, '#pin=39J49LL8T4');
});

test('a link followed with the editor open replaces the dropped pin', () => {
  const { map, hold, follow } = openMap('#pin=39J49LL8T4');
  hold.start();
  follow('#central-library');
  assert.equal(map.shown, undefined);
  hold.end();
  assert.equal(map.shown, '#central-library');
});

test('the editor can be opened again, and ending twice does nothing', () => {
  const { map, hold, back } = openMap('#rajiv-bhawan', '');
  hold.end();
  assert.equal(map.draws, 0);
  hold.start();
  hold.end();
  hold.end();
  assert.equal(map.draws, 1);
  hold.start();
  back();
  assert.equal(map.shown, undefined);
});
