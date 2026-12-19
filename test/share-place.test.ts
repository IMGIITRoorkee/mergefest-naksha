import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sharePlaceLink, type ShareActions } from '../src/share-place.ts';

const data = { title: 'Mahatma Gandhi Central Library', url: 'https://example.org/naksha/#central-library' };

function actions(overrides: Partial<ShareActions> = {}) {
  const calls = { shared: [] as ShareData[], copied: [] as string[] };
  const result: ShareActions = {
    share: async (shareData) => {
      calls.shared.push(shareData);
    },
    copy: async (text) => {
      calls.copied.push(text);
    },
    preferShareSheet: true,
    ...overrides,
  };
  return { actions: result, calls };
}

test('opens the share sheet with the place name and link where it is preferred', async () => {
  const { actions: a, calls } = actions();
  assert.equal(await sharePlaceLink(data, a), 'shared');
  assert.deepEqual(calls.shared, [{ title: data.title, url: data.url }]);
  assert.deepEqual(calls.copied, []);
});

test('copies the link on desktop, even when the browser can share', async () => {
  const { actions: a, calls } = actions({ preferShareSheet: false });
  assert.equal(await sharePlaceLink(data, a), 'copied');
  assert.deepEqual(calls.shared, []);
  assert.deepEqual(calls.copied, [data.url]);
});

test('copies the link when the browser cannot share', async () => {
  const { actions: a, calls } = actions({ share: undefined });
  assert.equal(await sharePlaceLink(data, a), 'copied');
  assert.deepEqual(calls.copied, [data.url]);
});

test('closing the share sheet without sharing is not an error and copies nothing', async () => {
  const { actions: a, calls } = actions({
    share: async () => {
      throw new DOMException('Share canceled', 'AbortError');
    },
  });
  assert.equal(await sharePlaceLink(data, a), 'cancelled');
  assert.deepEqual(calls.copied, []);
});

test('falls back to copying when the share sheet is refused', async () => {
  const { actions: a, calls } = actions({
    share: async () => {
      throw new DOMException('Not allowed', 'NotAllowedError');
    },
  });
  assert.equal(await sharePlaceLink(data, a), 'copied');
  assert.deepEqual(calls.copied, [data.url]);
});

test('reports a failure when the clipboard cannot be written', async () => {
  const { actions: a } = actions({
    preferShareSheet: false,
    copy: async () => {
      throw new DOMException('Denied', 'NotAllowedError');
    },
  });
  assert.equal(await sharePlaceLink(data, a), 'failed');
});
