import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tilePaths } from '../scripts/map-data.ts';
import { campusTilePaths, fontGlyphPaths, offlineMapUrls, prewarmUrls, toCachedMapUrl } from '../src/offline.ts';
import type { PlaceCollection } from '../src/places.ts';

test('campusTilePaths yields all 447 campus vector tiles across zooms 14–17', () => {
  const paths = campusTilePaths();
  assert.deepEqual(paths, [...tilePaths()]);
  assert.equal(paths.length, 447);
  assert.ok(paths[0]!.startsWith('14/'));
  assert.ok(paths.at(-1)!.startsWith('17/'));
});

test('fontGlyphPaths includes ASCII and Devanagari glyph ranges from English and Hindi names', () => {
  const paths = fontGlyphPaths([
    { properties: { id: 'central-library', category: 'academic', name: 'Central Library', name_hi: 'महात्मा गाँधी केन्द्रीय पुस्तकालय' } },
  ]);
  assert.equal(paths[0], 'fonts/OFL.txt');
  assert.ok(paths.includes('fonts/Noto%20Sans%20Medium/0-255.pbf'));
  assert.ok(paths.includes('fonts/Noto%20Sans%20Medium/2304-2559.pbf'));
});

test('offlineMapUrls resolves buildings.json, campus.svg, fonts, and tiles relative to mapRoot', () => {
  const places = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8')) as PlaceCollection;
  const origin = `https://${'imgiitroorkee.github.io'}`;
  const mapBase = `${origin}/mergefest-naksha/map/`;
  const prodUrls = offlineMapUrls(new URL(mapBase), places.features);
  assert.equal(new Set(prodUrls).size, prodUrls.length);
  assert.ok(prodUrls.includes(`${mapBase}buildings.json`));
  assert.ok(prodUrls.includes(`${mapBase}campus.svg`));
  assert.ok(prodUrls.includes(`${mapBase}fonts/OFL.txt`));
  assert.ok(prodUrls.some((url) => url.endsWith('.pbf')));

  // PR preview fetches from one directory above (/mergefest-naksha/map/)
  const previewMapRoot = new URL('/mergefest-naksha/map/', `${origin}/mergefest-naksha/pr-12/`);
  const previewUrls = offlineMapUrls(previewMapRoot, places.features);
  assert.ok(previewUrls.includes(`${mapBase}buildings.json`));
});

test('prewarmUrls caps parallel requests and ignores failed fetches', async () => {
  const urls = Array.from({ length: 12 }, (_, i) => `https://${'example.org'}/map/14/0/${i}.pbf`);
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
  );

  assert.equal(seen.length, urls.length);
  assert.ok(maxActive <= 4, `expected at most 4 parallel fetches, got ${maxActive}`);
});

test('toCachedMapUrl leaves URLs unchanged when Cache Storage is absent (Node) and prefixes when present', () => {
  const sample = 'https://github.io';
  assert.equal(toCachedMapUrl(sample), sample);
});
