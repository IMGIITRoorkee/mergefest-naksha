/// <reference types="vite-plugin-pwa/client" />
import { addProtocol } from 'maplibre-gl';

export const MAP_CACHE_NAME = 'naksha-map-v1';
export const MAP_CACHE_PROTOCOL = 'naksha-cache';

export function toCachedMapUrl(url: string): string {
  return typeof caches !== 'undefined' ? `${MAP_CACHE_PROTOCOL}://${url}` : url;
}

export async function fetchCachedMapResponse(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const cache = typeof caches !== 'undefined' ? await caches.open(MAP_CACHE_NAME) : undefined;
  const cached = await cache?.match(url);
  if (cached) {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void fetch(url, { mode: 'cors' })
        .then((fresh) => {
          if (fresh.ok && cache) void cache.put(url, fresh.clone());
        })
        .catch(() => {});
    }
    return cached;
  }
  const response = await fetch(input, { mode: 'cors', ...init });
  if (response.ok && cache) await cache.put(url, response.clone());
  return response;
}

async function readFromMapCache(url: string, abortSignal?: AbortSignal): Promise<ArrayBuffer> {
  const cache = typeof caches !== 'undefined' ? await caches.open(MAP_CACHE_NAME) : undefined;
  const cached = await cache?.match(url);
  if (cached) {
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void fetch(url, { mode: 'cors' })
        .then((fresh) => {
          if (fresh.ok && cache) void cache.put(url, fresh.clone());
        })
        .catch(() => {});
    }
    return cached.arrayBuffer();
  }
  const response = await fetch(url, { mode: 'cors', signal: abortSignal });
  if (!response.ok) {
    if (url.includes('/fonts/')) return new ArrayBuffer(0);
    throw new Error(`Failed to load ${url}: ${response.status}`);
  }
  if (cache) await cache.put(url, response.clone());
  return response.arrayBuffer();
}

let protocolRegistered = false;
export function registerMapCacheProtocol(): void {
  if (protocolRegistered || typeof caches === 'undefined') return;
  protocolRegistered = true;
  addProtocol(MAP_CACHE_PROTOCOL, async (params, abortController) => {
    const targetUrl = params.url.slice(`${MAP_CACHE_PROTOCOL}://`.length);
    const data = await readFromMapCache(targetUrl, abortController.signal);
    return { data };
  });
}

import { TILE_BOUNDS } from './campus.ts';
import type { Place } from './places.ts';

const DEFAULT_FONT_FACE = 'Noto Sans Medium';
const PREWARM_CONCURRENCY = 4;

/** Every campus vector tile path across zooms 14–17 (matches scripts/map-data.ts). */
export function campusTilePaths(bounds: readonly [number, number, number, number] = TILE_BOUNDS): string[] {
  const [west, south, east, north] = bounds;
  const paths: string[] = [];
  for (let z = 14; z <= 17; z++) {
    const n = 2 ** z;
    const column = (lng: number) => Math.floor(((lng + 180) / 360) * n);
    const row = (lat: number) =>
      Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2);
    for (let x = column(west); x <= column(east); x++) {
      for (let y = row(north); y <= row(south); y++) {
        paths.push(`${z}/${x}/${y}.pbf`);
      }
    }
  }
  return paths;
}

/** Font glyph PBF ranges needed by campus labels in English and Hindi. */
export function fontGlyphPaths(
  places: readonly Pick<Place, 'properties'>[],
  face: string = DEFAULT_FONT_FACE,
): string[] {
  const ranges = new Set<number>([0]);
  for (const place of places) {
    for (const text of [place.properties.name, place.properties.name_hi]) {
      if (!text) continue;
      for (const char of text) {
        ranges.add(char.charCodeAt(0) & 0xff00);
      }
    }
  }
  const encodedFace = encodeURIComponent(face);
  const paths = ['fonts/OFL.txt'];
  for (const start of [...ranges].sort((a, b) => a - b)) {
    paths.push(`fonts/${encodedFace}/${start}-${start + 255}.pbf`);
  }
  return paths;
}

/** All `/map/` assets needed so the full IITR campus works offline without manual panning. */
export function offlineMapUrls(mapRoot: URL, places: readonly Pick<Place, 'properties'>[]): string[] {
  const relative = [
    'buildings.json',
    'campus.svg',
    ...fontGlyphPaths(places),
    ...campusTilePaths(),
  ];
  return [...new Set(relative.map((path) => new URL(path, mapRoot).href))];
}

/** Fetches URLs in small parallel batches so the service worker caches them without saturating the network. */
export async function prewarmUrls(
  urls: readonly string[],
  fetchFn: (url: string) => Promise<unknown> = (url) => fetch(url, { mode: 'cors' }),
  concurrency: number = PREWARM_CONCURRENCY,
): Promise<void> {
  if (!urls.length) return;
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
    while (index < urls.length) {
      const url = urls[index++]!;
      try {
        await fetchFn(url);
      } catch {
        // Ignore transient offline or blocked-tile responses during background caching.
      }
    }
  });
  await Promise.all(workers);
}

function showUpdateBanner(onReload: () => Promise<void>): void {
  if (document.querySelector('.offline-update-banner')) return;
  const banner = document.createElement('div');
  banner.className = 'offline-update-banner';
  banner.setAttribute('role', 'status');

  const text = document.createElement('span');
  text.textContent = 'New map data available.';

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => {
    reload.disabled = true;
    void navigator.serviceWorker?.getRegistration().then((reg) => {
      reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    });
    void onReload();
    window.setTimeout(() => window.location.reload(), 150);
  });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'offline-update-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss update notice');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => banner.remove());

  banner.append(text, reload, dismiss);
  document.body.append(banner);
}

export function registerOfflineSw(onRegistered?: () => void): void {
  if (import.meta.env?.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  void import('virtual:pwa-register').then(({ registerSW }) => {
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW() {
        onRegistered?.();
      },
      onNeedRefresh() {
        showUpdateBanner(() => updateSW(true));
      },
    });
  });
}

export function setUpOffline(
  mapRoot: URL,
  places: readonly Pick<Place, 'properties'>[],
  whenReady?: (run: () => void) => void,
): void {
  let prewarmed = false;
  const prewarm = () => {
    if (prewarmed) return;
    prewarmed = true;
    const start = () => void prewarmUrls(offlineMapUrls(mapRoot, places));
    if (whenReady) whenReady(start);
    else start();
  };

  registerMapCacheProtocol();
  registerOfflineSw(prewarm);
}
