import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { escapeHtml } from '../scripts/place-page-html.ts';
import { CATEGORIES } from '../src/categories.ts';
import { buildFixture, noChromium, removeFixture } from './build-fixture.ts';

test('built static pages cover every current place with escaped metadata, canonical URLs and sitemap entries', (t) => {
  const dist = buildFixture({ images: false });
  t.after(() => removeFixture(dist));
  const root = join(dist, 'dist/place');
  const places = JSON.parse(readFileSync('data/places.geojson', 'utf8')) as {
    features: { properties: { id: string; name: string; category: string } }[];
  };
  const retired = JSON.parse(readFileSync('data/retired-place-ids.json', 'utf8')) as Record<string, unknown>;
  const sitemap = readFileSync(join(dist, 'dist/sitemap.xml'), 'utf8');
  const ids = new Set<string>();
  for (const place of places.features) {
    const { id, name } = place.properties;
    ids.add(id);
    const html = readFileSync(join(root, id, 'index.html'), 'utf8');
    const label = CATEGORIES[place.properties.category as keyof typeof CATEGORIES].label;
    const description = `Find ${name} (${label}) at IIT Roorkee on Naksha's campus map.`;
    assert.ok(html.includes(`<h1>${name}</h1>`), `${id} static no-script name/category missing`);
    assert.ok(html.includes(`>${label}</p>`), `${id} static category missing`);
    assert.ok(html.includes(`<p>${escapeHtml(description)}</p>`), `${id} static description missing without JavaScript`);
    assert.equal(html.match(/<title>(.*?)<\/title>/)?.[1], `${escapeHtml(name)} · ${escapeHtml(label)} | Naksha`);
    assert.ok(html.includes(`name="description" content="${escapeHtml(description)}"`));
    assert.match(html, /class="place-page-map-link"[^>]*>Back to the map<\/a>/);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    assert.ok(canonical?.startsWith('https://'), `${id} canonical URL must be absolute`);
    assert.equal(html.match(/<meta property="og:url" content="([^"]+)"/)?.[1], canonical);
    assert.equal(
      html.match(/<meta property="og:title" content="([^"]+)"/)?.[1],
      `${escapeHtml(name)} · ${escapeHtml(label)} | Naksha`,
    );
    assert.equal(html.match(/<meta property="og:description" content="([^"]+)"/)?.[1], escapeHtml(description));
    assert.equal(html.match(/property="og:title"/g)?.length, 1, `${id} has the home page's link preview too`);
    assert.ok(html.includes('href="/favicon.svg"'), `${id} favicon must not be relative to the place page`);
    assert.ok(sitemap.includes(`<loc>${canonical}</loc>`), `${id} missing from sitemap`);
  }
  const entries = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.equal(entries.length, ids.size);
  assert.equal(new Set(entries).size, entries.length);
  for (const id of Object.keys(retired)) {
    assert.ok(existsSync(join(root, id, 'index.html')), `${id} retired page missing`);
  }
  assert.equal(readdirSync(root).length, places.features.length + Object.keys(retired).length);
});

test('preview images are valid PNGs with matching social metadata for a small place fixture', { skip: noChromium }, (t) => {
  const repo = process.cwd();
  const dist = buildFixture({ images: false });
  t.after(() => removeFixture(dist));
  const fullPlaces = JSON.parse(readFileSync('data/places.geojson', 'utf8')) as {
    type: string;
    features: { properties: { id: string; name: string; category: string } }[];
  };
  const subset = { ...fullPlaces, features: fullPlaces.features.slice(0, 3) };
  const subsetFile = join(dist, 'places-subset.geojson');
  const retiredFile = join(dist, 'retired-subset.json');
  writeFileSync(subsetFile, JSON.stringify(subset));
  writeFileSync(retiredFile, '{}');
  const mapBase = existsSync(join(dist, 'public/map/fonts/OFL.txt'))
    ? '/map/'
    : 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
  const result = spawnSync(process.execPath, ['scripts/build-place-pages.ts'], {
    cwd: dist,
    env: {
      ...process.env,
      PLACE_BASE: '/',
      SITE_ORIGIN: 'https://example.test',
      VITE_MAP_BASE: mapBase,
      PLACE_IMAGE_CACHE: join(repo, '.place-image-cache'),
      PLACE_DATA_FILE: subsetFile,
      RETIRED_PLACE_IDS_FILE: retiredFile,
    },
    encoding: 'utf8',
    timeout: 90_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const root = join(dist, 'dist/place');
  for (const place of subset.features) {
    const { id } = place.properties;
    const html = readFileSync(join(root, id, 'index.html'), 'utf8');
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    assert.ok(canonical?.startsWith('https://'), `${id} canonical URL must be absolute`);
    const image = readFileSync(join(root, id, 'preview.png'));
    const imageUrl = new URL('preview.png', canonical);
    imageUrl.searchParams.set('v', createHash('sha256').update(image).digest('hex').slice(0, 16));
    assert.equal(html.match(/<meta property="og:image" content="([^"]+)"/)?.[1], imageUrl.href);
    assert.match(html, /<meta property="og:image:type" content="image\/png">/);
    assert.match(html, /<meta property="og:image:width" content="1200">/);
    assert.match(html, /<meta property="og:image:height" content="630">/);
    assert.equal(html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1], imageUrl.href);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.ok(html.indexOf('property="og:image"') < 300 * 1024, `${id} OG metadata must be near the start of the document`);
    assert.equal(image.readUInt32BE(16), 1200);
    assert.equal(image.readUInt32BE(20), 630);
    assert.ok(image.length < 600 * 1024, `${id} image exceeds WhatsApp's documented size limit`);
  }
});
