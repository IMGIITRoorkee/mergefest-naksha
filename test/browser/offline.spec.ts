import { expect, test } from '@playwright/test';

test.describe('offline PWA support', () => {
  test.use({ serviceWorkers: 'allow' });

  test('registers service worker, serves map and QR cards offline, excludes pr-* paths, and prompts on update', async ({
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
    await Promise.all([
      page.waitForNavigation(),
      banner.getByRole('button', { name: 'Reload' }).click({ noWaitAfter: true }),
    ]);
    await expect(banner).toBeHidden();
  });
});
