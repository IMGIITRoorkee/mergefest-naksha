import { expect, test } from '@playwright/test';

test.describe('offline PWA support', () => {
  test.use({ serviceWorkers: 'allow' });

  test('registers service worker, serves app shell offline, and shows update prompt when sw updates', async ({
    page,
    context,
  }) => {
    await page.goto('/');

    // Manifest and icons are linked for installability.
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest\.webmanifest$/);

    // Wait for the built service worker to register and activate.
    await page.waitForFunction(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });

    // Reload once so the service worker controls the document, then go offline.
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    await context.setOffline(true);
    await page.reload();

    // App shell, search, and place popups still work completely offline.
    await expect(page.getByRole('heading', { name: 'Naksha' })).toBeVisible();
    const search = page.getByRole('combobox', { name: 'Search places' });
    await search.fill('LHC');
    await page.getByRole('option', { name: /New Lecture Hall Complex/i }).click();
    await expect(page.getByRole('heading', { name: 'New Lecture Hall Complex' })).toBeVisible();

    await context.setOffline(false);

    // Registering a newer service worker URL at the same scope triggers onNeedRefresh and shows the reload banner.
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js?v=2', { scope: './' });
    });

    const banner = page.locator('.offline-update-banner');
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Reload' }).click();
    await expect(banner).toBeHidden();
  });
});
