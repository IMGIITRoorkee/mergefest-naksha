import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tilePaths } from '../scripts/map-data.ts';
import {
  FILE_EXTENSION_PATH,
  PR_PREVIEW_PATH,
  campusTilePaths,
  fontGlyphPaths,
  offlineMapUrls,
  prewarmUrls,
  whenServiceWorkerControls,
} from '../src/offline.ts';
import type { PlaceCollection } from '../src/places.ts';

test('campusTilePaths yields all 447 campus vector tiles across zooms 14–17', () => {
  const paths = campusTilePaths();
  assert.deepEqual(paths, [...tilePaths()]);
  assert.equal(paths.length, 447);
  assert.ok(paths[0]!.startsWith('14/'));
  assert.ok(paths.at(-1)!.startsWith('17/'));
});

test('fontGlyphPaths includes ASCII and Devanagari ranges and handles empty or duplicate inputs', () => {
  assert.deepEqual(fontGlyphPaths([]), ['fonts/OFL.txt', 'fonts/Noto%20Sans%20Medium/0-255.pbf']);

  const paths = fontGlyphPaths([
    { properties: { id: 'central-library', category: 'academic', name: 'Central Library', name_hi: 'महात्मा गाँधी केन्द्रीय पुस्तकालय' } },
    { properties: { id: 'main-building', category: 'academic', name: 'Main Building', name_hi: 'मुख्य भवन' } },
  ]);
  assert.equal(paths[0], 'fonts/OFL.txt');
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.includes('fonts/Noto%20Sans%20Medium/0-255.pbf'));
  assert.ok(paths.includes('fonts/Noto%20Sans%20Medium/2304-2559.pbf'));
});

test('offlineMapUrls resolves buildings.json, campus.svg, fonts, and tiles relative to mapRoot', () => {
  const places = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8')) as PlaceCollection;
  const mapBase = 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
  const prodUrls = offlineMapUrls(new URL(mapBase), places.features);
  assert.equal(new Set(prodUrls).size, prodUrls.length);
  assert.ok(prodUrls.includes(mapBase + 'buildings.json'));
  assert.ok(prodUrls.includes(mapBase + 'campus.svg'));
  assert.ok(prodUrls.includes(mapBase + 'fonts/OFL.txt'));
  assert.ok(prodUrls.some((url) => url.endsWith('.pbf')));

  // PR preview fetches from one directory above (/mergefest-naksha/map/)
  const previewMapRoot = new URL('/mergefest-naksha/map/', 'https://imgiitroorkee.github.io/mergefest-naksha/pr-12/');
  const previewUrls = offlineMapUrls(previewMapRoot, places.features);
  assert.ok(previewUrls.includes(mapBase + 'buildings.json'));
});

test('navigateFallbackDenylist patterns exclude PR previews and files with extensions without matching app routes', () => {
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/pr-12/'), true);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/pr-248/cards.html'), true);
  assert.equal(PR_PREVIEW_PATH.test('/pr-1'), true);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/'), false);
  assert.equal(PR_PREVIEW_PATH.test('/mergefest-naksha/practice/'), false);

  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/places.geojson'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/events.json'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/events.ics'), true);
  assert.equal(FILE_EXTENSION_PATH.test('/mergefest-naksha/'), false);
});

test('whenServiceWorkerControls waits for controllerchange when no controller is active yet', () => {
  let called = 0;
  let listener: (() => void) | undefined;

  whenServiceWorkerControls(
    {
      controller: null,
      addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
        listener = cb as () => void;
      },
    },
    () => {
      called += 1;
    },
  );
  assert.equal(called, 0);
  assert.ok(listener);
  listener();
  assert.equal(called, 1);

  // When controller is already active, runs immediately.
  whenServiceWorkerControls(
    {
      controller: {} as ServiceWorker,
      addEventListener: () => {
        throw new Error('should not register listener when already controlled');
      },
    },
    () => {
      called += 1;
    },
  );
  assert.equal(called, 2);
});

test('prewarmUrls skips cached entries, caps parallel requests, and tolerates cache or network failures', async () => {
  await prewarmUrls([], async () => {
    throw new Error('should not run');
  });

  const urls = Array.from({ length: 12 }, (_, i) => 'https://example.org' + i + '.pbf');
  const cached = new Set([urls[0]!, urls[5]!, urls[11]!]);
  let active = 0;
  let maxActive = 0;
  const seen: string[] = [];

  await prewarmUrls(
    urls,
    async (url) => {
      seen.push(url);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      if (url.endsWith('/3.pbf')) throw new Error('network error');
    },
    4,
    async () => ({
      match: async (url) => (cached.has(url) ? {} : undefined),
    }),
  );

  assert.equal(seen.length, urls.length - cached.size);
  assert.ok(seen.every((url) => !cached.has(url)));
  assert.ok(maxActive <= 4, 'expected at most 4 parallel fetches, got ' + maxActive);

  // When Cache Storage throws (blocked/quota), prewarmUrls falls back cleanly instead of throwing.
  const fetchedWhenBlocked: string[] = [];
  await prewarmUrls(
    urls.slice(0, 2),
    async (url) => {
      fetchedWhenBlocked.push(url);
    },
    2,
    async () => ({
      match: async () => {
        throw new Error('SecurityError');
      },
    }),
  );
  assert.deepEqual(fetchedWhenBlocked, urls.slice(0, 2));
});
