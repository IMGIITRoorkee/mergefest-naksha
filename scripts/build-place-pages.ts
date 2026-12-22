import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { escapeHtml, retiredPageHtml } from './place-page-html.ts';
import { placePreviewReadinessError } from './place-preview-readiness.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';
import { validateRetiredPlaceIds } from '../src/place-ids.ts';

const base = (process.env.PLACE_BASE ?? '/').replace(/\/?$/, '/');
const origin = process.env.SITE_ORIGIN ?? 'http://localhost';
const places = JSON.parse(
  readFileSync(process.env.PLACE_DATA_FILE ?? 'data/places.geojson', 'utf8'),
) as {
  features: {
    properties: { id: string; name: string; category: string };
    geometry: { coordinates: number[] };
  }[];
};
const retired = JSON.parse(
  readFileSync(process.env.RETIRED_PLACE_IDS_FILE ?? 'data/retired-place-ids.json', 'utf8'),
) as Record<string, string | { reason: string }>;
const retirementErrors = validateRetiredPlaceIds(
  retired,
  new Set(places.features.map((place) => place.properties.id)),
);
if (retirementErrors.length) {
  throw new Error(`data/retired-place-ids.json has problems:\n${retirementErrors.join('\n')}`);
}

const urls: string[] = [];
const output = 'dist/place';
const imageCache = process.env.PLACE_IMAGE_CACHE ?? '.place-image-cache';
mkdirSync(imageCache, { recursive: true });
const skipImages = process.env.PLACE_SKIP_IMAGES === '1';

function tileFingerprint(dir = 'public/map'): string {
  if (!existsSync(dir)) return 'remote-map-assets';

  const hash = createHash('sha256');
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    hash.update(name);
    if (statSync(path).isDirectory()) hash.update(tileFingerprint(path));
    else hash.update(readFileSync(path));
  }
  return hash.digest('hex');
}

function validPreview(path: string): boolean {
  if (!existsSync(path)) return false;

  const image = readFileSync(path);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return (
    image.length >= 24 &&
    image.subarray(0, 8).equals(signature) &&
    image.readUInt32BE(16) === 1200 &&
    image.readUInt32BE(20) === 630
  );
}

const rendererFiles = [
  'src/basemap.ts',
  'src/categories.ts',
  'src/main.ts',
  'src/spread-dots.ts',
  'src/building-highlight.ts',
  'src/building-use.ts',
  'src/i18n.ts',
  'src/campus.ts',
  'src/style.css',
  'scripts/build-place-pages.ts',
  'index.html',
  'vite.config.ts',
];
const tilesHash = tileFingerprint();
const rendererHash = createHash('sha256');
for (const file of rendererFiles) {
  rendererHash.update(file);
  rendererHash.update(readFileSync(file));
}
const rendererDigest = rendererHash.digest('hex');
if (existsSync(output)) rmSync(output, { recursive: true, force: true });

for (const place of places.features) {
  const { id, name, category } = place.properties;
  const label = CATEGORIES[category as Category]?.label ?? category;
  const path = `${base}place/${id}/`;
  const url = new URL(path, origin).href;
  const title = `${name} · ${label} | Naksha`;
  const description = `Find ${name} (${label}) at IIT Roorkee on Naksha's campus map.`;
  const dir = join(output, id);
  urls.push(url);
  mkdirSync(dir, { recursive: true });

  const canonicalAndSocialTags = [
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
  ].join('');
  const noScriptContent =
    `<div id="map"></div><noscript><main><h1>${escapeHtml(name)}</h1>` +
    `<p>${escapeHtml(label)}</p><p>${escapeHtml(description)}</p></main></noscript>`;
  const backLink =
    `<a class="place-page-map-link" href="${escapeHtml(base)}" ` +
    'style="position:fixed;z-index:20;left:12px;bottom:44px;background:white;' +
    'padding:8px 12px;border-radius:6px">Back to the map</a></body>';
  const template = readFileSync('dist/index.html', 'utf8')
    // This page has its own link preview tags, and is two folders below the home page.
    .replace(/\s*<meta (?:property="og:|name="twitter:)[^>]*>/g, '')
    .replaceAll('href="./favicon.svg"', `href="${escapeHtml(base)}favicon.svg"`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/>/,
      `<meta name="description" content="${escapeHtml(description)}" />`,
    )
    .replace('</head>', `${canonicalAndSocialTags}</head>`)
    .replace('<div id="map"></div>', noScriptContent)
    .replace('</body>', backLink);
  writeFileSync(join(dir, 'index.html'), template);
}

for (const [old, target] of Object.entries(retired)) {
  const dir = join(output, old);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), retiredPageHtml(target, base));
}

const sitemap =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  urls.map((url) => `<url><loc>${escapeHtml(url)}</loc></url>`).join('') +
  '</urlset>';
writeFileSync('dist/sitemap.xml', sitemap);

const mime: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.png': 'image/png',
  '.mjs': 'text/javascript',
  '.pbf': 'application/x-protobuf',
};
const server = createServer((req, res) => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad path');
    return;
  }

  if (base !== '/' && pathname.startsWith(base)) pathname = `/${pathname.slice(base.length)}`;
  if (pathname.endsWith('/')) pathname += 'index.html';
  const root = resolve('dist');
  const file = resolve(root, `.${pathname}`);
  if (file !== root && !file.startsWith(root + sep)) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  try {
    if (!statSync(file).isFile()) throw new Error();
    const extension = Object.keys(mime).find((ext) => file.endsWith(ext)) ?? '';
    res.setHeader('Content-Type', mime[extension] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
});

const serverReady = skipImages ? false : await new Promise<boolean>((resolve) => {
  server.once('listening', () => resolve(true));
  server.once('error', (error) => {
    console.error(`Preview server unavailable; continuing without map images: ${error.message}`);
    resolve(false);
  });
  server.listen(0, '127.0.0.1');
});
if (skipImages) {
  console.log('Preview image rendering skipped by PLACE_SKIP_IMAGES.');
}
const usedCacheFiles = new Set<string>();
let imageLoopCompleted = false;
const address = server.address();
let browser;
try {
  if (skipImages) {
    // Tests that only inspect page HTML can skip expensive browser renders.
  } else {
  if (!serverReady || !address || typeof address === 'string') {
    throw new Error('Preview server did not bind');
  }

  browser = await chromium.launch({ headless: true });
  const browserVersion = browser.version();
  const pending: {
    place: (typeof places.features)[number];
    file: string;
    cached: string;
    simulatedFailure: boolean;
  }[] = [];
  for (const place of places.features) {
    const { id } = place.properties;
    const file = join(output, id, 'preview.png');
    const simulatedFailure = process.env.PLACE_IMAGE_FAIL_ID === id;
    const failureCase = simulatedFailure
      ? (process.env.PLACE_IMAGE_FAIL_REASON ?? 'Injected image rendering failure for verification')
      : undefined;
    const keyData = {
      place,
      tileRoot: process.env.VITE_MAP_BASE || `${base}map/`,
      tileVersion: process.env.PLACE_TILE_CACHE_VERSION ?? '',
      tilesHash,
      rendererHash: rendererDigest,
      browser: browserVersion,
      width: 1200,
      height: 630,
      failureCase,
      version: 1,
    };
    const key = createHash('sha256').update(JSON.stringify(keyData)).digest('hex');
    const cacheFile = `${key}.png`;
    const cached = join(imageCache, cacheFile);
    if (!simulatedFailure) usedCacheFiles.add(cacheFile);
    if (!simulatedFailure && validPreview(cached)) {
      copyFileSync(cached, file);
      continue;
    }
    if (existsSync(cached)) rmSync(cached, { force: true });
    pending.push({ place, file, cached, simulatedFailure });
  }

  let nextIndex = 0;
  const workerCount = Math.min(4, pending.length);
  const renderWorker = async () => {
    const page = await browser!.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    try {
      while (nextIndex < pending.length) {
        const item = pending[nextIndex++]!;
        const { id, name } = item.place.properties;
        const vectorTileErrors: string[] = [];
        let vectorTileResponses = 0;
        const onVectorTileResponse = (response: import('playwright').Response) => {
          if (!/\.pbf(?:[?#]|$)/i.test(response.url())) return;
          if (response.ok()) vectorTileResponses++;
          else vectorTileErrors.push(`${response.status()} ${response.url()}`);
        };
        const onVectorTileFailure = (request: import('playwright').Request) => {
          if (/\.pbf(?:[?#]|$)/i.test(request.url())) {
            vectorTileErrors.push(`${request.failure()?.errorText ?? 'request failed'} ${request.url()}`);
          }
        };

        try {
          if (item.simulatedFailure) {
            throw new Error(
              process.env.PLACE_IMAGE_FAIL_REASON ?? 'Injected image rendering failure for verification',
            );
          }
          page.on('response', onVectorTileResponse);
          page.on('requestfailed', onVectorTileFailure);
          await page.goto(
            `http://127.0.0.1:${address.port}${base}place/${encodeURIComponent(id)}/?preview-place=${encodeURIComponent(id)}`,
            { waitUntil: 'domcontentloaded', timeout: 15000 },
          );
          await page.waitForSelector('.maplibregl-canvas', { timeout: 10000 });
          await page.evaluate(() => document.fonts.ready);

          let readinessTimedOut = false;
          try {
            await page.waitForFunction(
              () => {
                const state = document.documentElement.dataset;
                return state.mapIdle === 'true' || Boolean(state.mapError || state.mapLoadError);
              },
              { timeout: 30000 },
            );
          } catch {
            readinessTimedOut = true;
          }
          const readiness = await page.evaluate(() => {
            const state = document.documentElement.dataset;
            return {
              idle: state.mapIdle === 'true',
              styleLoaded: state.mapStyleLoaded === 'true',
              tilesLoaded: state.mapTilesLoaded === 'true',
              sourceLoaded: state.mapSourceLoaded === 'true',
              roadFeatureCount: Number(state.mapRoadFeatures ?? 0),
              buildingFeatureCount: Number(state.mapBuildingFeatures ?? 0),
              error: state.mapError || state.mapLoadError || undefined,
            };
          });
          const readinessError = placePreviewReadinessError(readiness, vectorTileResponses);
          if (readinessError) {
            const timeout = readinessTimedOut ? 'Timed out after 30000 ms. ' : '';
            const tileErrors = vectorTileErrors.length ? ` Tile errors: ${vectorTileErrors.join('; ')}` : '';
            throw new Error(`${timeout}${readinessError}.${tileErrors}`);
          }

          await page.evaluate(() => {
            document
              .querySelectorAll(
                '.title-card,.legend-card,.maplibregl-popup,.map-status,' +
                  '.maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right,.place-page-map-link',
              )
              .forEach((node) => node.remove());
            const pin = document.createElement('div');
            pin.setAttribute('aria-hidden', 'true');
            pin.style.cssText =
              'position:fixed;left:50%;top:50%;width:28px;height:40px;' +
              'transform:translate(-50%,-100%);z-index:9999;' +
              'filter:drop-shadow(0 1px 3px #333)';
            pin.innerHTML =
              '<svg viewBox="0 0 28 40" width="28" height="40" aria-hidden="true">' +
              '<path d="M14 1C6.82 1 1 6.82 1 14c0 9.2 13 24.5 13 24.5S27 23.2 27 14C27 6.82 21.18 1 14 1Z" ' +
              'fill="#b3364e" stroke="#fff" stroke-width="2"/>' +
              '<circle cx="14" cy="14" r="4" fill="#fff"/></svg>';
            document.body.append(pin);
            const label = document.createElement('div');
            label.textContent = '© OpenStreetMap contributors';
            label.style.cssText =
              'position:fixed;right:8px;bottom:4px;background:#fffE;color:#26343c;' +
              'padding:3px 6px;font:12px sans-serif;z-index:10000';
            document.body.append(label);
          });
          await page.screenshot({ path: item.file, fullPage: false });
          copyFileSync(item.file, item.cached);
        } catch (error) {
          rmSync(item.file, { force: true });
          console.error(
            `Preview image failed for ${id} (${name}): ${error instanceof Error ? error.message : String(error)}`,
          );
        } finally {
          page.off('response', onVectorTileResponse);
          page.off('requestfailed', onVectorTileFailure);
        }
      }
    } finally {
      await page.close();
    }
  };
  await Promise.all(Array.from({ length: workerCount }, renderWorker));
  imageLoopCompleted = true;
  }
} catch (error) {
  console.error(
    `Preview image renderer unavailable: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await browser?.close();
  if (server.listening) server.close();
}

const shouldPruneCache =
  imageLoopCompleted &&
  (process.env.PLACE_PRUNE_IMAGE_CACHE === '1' ||
    (!process.env.PLACE_DATA_FILE && !process.env.PLACE_IMAGE_FAIL_ID));
if (shouldPruneCache) {
  let pruned = 0;
  for (const entry of readdirSync(imageCache)) {
    if (!entry.endsWith('.png') || usedCacheFiles.has(entry)) continue;
    rmSync(join(imageCache, entry), { force: true });
    pruned++;
  }
  if (pruned > 0) console.log(`Pruned ${pruned} unused preview image(s) from cache.`);
}

for (const place of places.features) {
  const id = place.properties.id;
  const dir = join(output, id);
  const file = join(dir, 'index.html');
  const preview = join(dir, 'preview.png');
  if (!existsSync(preview)) continue;

  const imageVersion = createHash('sha256')
    .update(readFileSync(preview))
    .digest('hex')
    .slice(0, 16);
  const imageUrl = new URL(`${base}place/${id}/preview.png`, origin);
  imageUrl.searchParams.set('v', imageVersion);
  const image = imageUrl.href;
  const imageTags = [
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta name="twitter:image" content="${escapeHtml(image)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
  ].join('');
  const html = readFileSync(file, 'utf8').replace('</head>', `${imageTags}</head>`);
  writeFileSync(file, html);
}

console.log(`Generated ${urls.length} place pages and sitemap.`);
