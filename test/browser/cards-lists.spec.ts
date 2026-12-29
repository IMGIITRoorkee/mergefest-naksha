import { expect, test } from '@playwright/test';

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
});

test('cards.html filters by shared #list= link, composes with search, category and Hindi toggle, and clears', async ({ page }) => {
  await page.goto('/cards.html#list=Orientation/main-building,central-library,sbi');

  const banner = page.locator('#card-list-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Orientation');
  await expect(page.locator('#card-list-field')).toBeHidden();

  const visibleCards = page.locator('#cards > li:not([hidden])');
  await expect(visibleCards).toHaveCount(3);
  await expect(page.locator('#card-count')).toHaveText('3 cards');
  await expect(page.locator('#all-pdf')).toHaveText('3 matching as PDF (1 A4 page)');
  await expect(page.locator('#all-png')).toHaveText('3 matching as PNG (zip)');
  await expect(page.locator('#all-pdf')).toBeEnabled();
  await expect(page.locator('#all-png')).toBeEnabled();

  await page.locator('#card-category').selectOption('academic');
  await expect(visibleCards).toHaveCount(2);
  await expect(page.locator('#card-count')).toHaveText('2 cards');
  await expect(page.locator('#all-pdf')).toHaveText('2 matching as PDF (1 A4 page)');
  await expect(page.locator('#all-png')).toHaveText('2 matching as PNG (zip)');

  await page.locator('#card-search').fill('पुस्तकालय');
  await expect(visibleCards).toHaveCount(1);
  await page.locator('#lang-toggle').click();
  await expect(page.locator('#lang-toggle')).toHaveText('English');
  await expect(visibleCards).toHaveCount(1);

  await page.locator('#card-search').fill('no-such-card');
  await expect(visibleCards).toHaveCount(0);
  await expect(page.locator('#all-pdf')).toBeDisabled();
  await expect(page.locator('#all-png')).toBeDisabled();

  await page.locator('#card-search').fill('');
  await page.locator('#card-category').selectOption('');
  await page.locator('#card-list-clear').click();
  await expect(banner).toBeHidden();
  await expect(page).toHaveURL('/cards.html');
  const totalCount = await page.locator('#cards > li').count();
  expect(totalCount).toBeGreaterThan(3);
  await expect(visibleCards).toHaveCount(totalCount);
  await expect(page.locator('#all-pdf')).toHaveText(`सभी ${totalCount} PDF में (${Math.ceil(totalCount / 12)} A4 पेज)`);
});

test('cards.html reports omitted non-directory buildings and skipped IDs for shared and saved lists', async ({ page }) => {
  await page.goto('/cards.html#list=Mixed/central-library,building%2Fway%2F999999999,not-a-place');

  const banner = page.locator('#card-list-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Mixed');
  await expect(banner).toContainText('1 building not in the directory left out (no QR card)');
  await expect(banner).toContainText('1 place skipped, no longer on the map');
  await expect(page.locator('#cards > li:not([hidden])')).toHaveCount(1);
  await expect(page.locator('#card-count')).toHaveText('1 card');

  await page.evaluate(() => {
    localStorage.setItem(
      'naksha.named-lists.v1',
      JSON.stringify([
        { id: 'saved-1', name: 'Campus Tour', placeIds: ['sbi', 'main-building', 'building/way/999999999'] },
      ]),
    );
  });
  await page.goto('/cards.html');
  await expect(page.locator('#card-list-field')).toBeVisible();
  await page.locator('#card-list').selectOption('saved-1');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Campus Tour');
  await expect(banner).toContainText('1 building not in the directory left out (no QR card)');
  await expect(page.locator('#cards > li:not([hidden])')).toHaveCount(2);
  await expect(page.locator('#all-pdf')).toHaveText('2 matching as PDF (1 A4 page)');
});

test('My lists and shared list banner link to cards.html filtered to that list', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'naksha.named-lists.v1',
      JSON.stringify([{ id: 'list-1', name: 'Money / bank', placeIds: ['sbi', 'central-library'] }]),
    );
  });
  await page.goto('/#list=Money%20%2F%20bank/sbi,central-library');

  const bannerLink = page.locator('#search-note a.list-cards-link');
  await expect(bannerLink).toBeVisible();
  await expect(bannerLink).toHaveText('QR cards');
  await expect(bannerLink).toHaveAttribute('href', /\/cards\.html#list=Money%20%2F%20bank\/sbi,central-library$/);

  const listButton = page.getByRole('button', { name: 'List of places' });
  if (!(await listButton.isVisible())) await page.getByRole('button', { name: 'More', exact: true }).click();
  await listButton.click();
  const dialog = page.locator('#place-list');
  await dialog.locator('summary').click();
  const myListLink = dialog.locator('a.list-cards-link');
  await expect(myListLink).toBeVisible();
  await expect(myListLink).toHaveText('QR cards');
  await expect(myListLink).toHaveAttribute('href', /\/cards\.html#list=Money%20%2F%20bank\/sbi,central-library$/);
});
