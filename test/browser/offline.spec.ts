import { expect, test } from '@playwright/test';

test.describe('offline PWA support', () => {
  test.use({ serviceWorkers: 'allow' });

  test('caches all 447 tiles after the first visit, serves data files directly, works offline, and prompts on update', async ({
    page,
    context,
  }) => {
    await context.route('**/map/**', async (route) => {
      const url = route.request().url();
      const body = url.endsWith('buildings.json')
        ? '{}'
        : url.endsWith('campus.svg')
          ? '<svg xmlns="http://w3.org" viewBox="0 0 100 100"><path class="campus-boundary" d="M0 0"/><path class="campus-roads" d="M0 0"/><path class="campus-paths" d="M0 0"/><g class="campus-buildings"><path d="M0 0"/></g></svg>'
          : 'ok';
      await route.fulfill({
        status: 200,
        contentType: url.endsWith('.json') ? 'application/json' : 'application/octet-stream',
        body,
      });
    });

    await page.goto('/');

    // Manifest and icons are linked for installability.
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest\.webmanifest$/);

    // On the very first visit, clientsClaim takes control and prewarms all 447 campus tiles into naksha-map-v1.
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const cache = await caches.open('naksha-map-v1');
          const keys = await cache.keys();
          const tiles = keys.filter((req) => /\/\d+\/\d+\/\d+\.pbf$/.test(new URL(req.url).pathname));
          return tiles.length;
        }),
      )
      .toBe(447);

    // Direct data files with extensions (places.geojson, events.json, events.ics) are served as files, not index.html.
    for (const [path, expectedType] of [
      ['/places.geojson', 'application/geo+json'],
      ['/events.json', 'application/json'],
      ['/events.ics', 'text/calendar'],
    ] as const) {
      const res = await page.evaluate(async (p) => {
        const r = await fetch(p);
        return { status: r.status, type: r.headers.get('content-type') ?? '' };
      }, path);
      expect(res.status).toBe(200);
      expect(res.type).toContain(expectedType);
    }

    // Go completely offline and reload the map.
    await context.setOffline(true);
    await page.goto('/');

    // App shell, search, and place popups still work completely offline.
    await expect(page.getByRole('heading', { name: 'Naksha' })).toBeVisible();
    const search = page.getByRole('combobox', { name: 'Search places' });
    await search.fill('LHC');
    await page.getByRole('option', { name: /New Lecture Hall Complex/i }).click();
    await expect(page.getByRole('heading', { name: 'New Lecture Hall Complex' })).toBeVisible();

    // QR cards page also works offline.
    await page.goto('/cards.html');
    await expect(page.getByRole('heading', { name: 'QR cards' })).toBeVisible();

    await context.setOffline(false);

    // Navigating to a PR preview subpath (/pr-12/) is NOT hijacked by the root SW navigateFallback.
    const previewResponse = await page.goto('/pr-12/');
    expect(previewResponse?.fromServiceWorker()).toBe(false);

    // Return to root and verify update banner appears when a newer SW registers.
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js?v=2', { scope: './' });
    });

    const banner = page.locator('.offline-update-banner');
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Reload' }).click();
    await expect(banner).toBeHidden();
  });
});
