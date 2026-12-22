import { expect, test, type Page } from '@playwright/test';

const ids = ['main-building', 'central-library', 'sbi'];
const link = `/#list=First%20week%20%2F%20food%2C%20%F0%9F%8E%93/${ids.join(',')}`;
const name = 'First week / food, 🎓';

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
});

const savedLists = (page: Page): Promise<{ id: string; name: string; placeIds: string[] }[]> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('naksha.named-lists.v1') ?? '[]'));

test('a list is shared from My lists, opened in a fresh browser and saved', async ({ page, browser, baseURL }) => {
  // Without a share sheet, Share copies the link.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { document.title = text; } } });
  });
  await page.goto('/#sbi');
  await page.locator('.maplibregl-popup').getByRole('button', { name: 'Add to list' }).click();
  await page.getByRole('button', { name: 'New list' }).click();
  await page.getByLabel('List name').fill('Draft');
  await page.getByRole('button', { name: 'Create list' }).click();
  await page.getByRole('checkbox', { name: 'Draft' }).check();
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'List of places' }).click();
  const dialog = page.locator('#place-list');
  await dialog.locator('summary').click();
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await dialog.getByLabel('List name').fill('Money / bank');
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await dialog.getByRole('button', { name: 'Share a link to Money / bank' }).click();
  await expect(dialog.getByText('Link copied')).toBeVisible();
  const url = await page.title();
  expect(url).toBe(`${baseURL}/#list=Money%20%2F%20bank/sbi`);

  // My own list is the same view, with nothing to save.
  await dialog.getByRole('button', { name: 'Show on map: Money / bank' }).click();
  const ownNote = page.locator('#search-note');
  await expect(ownNote).toContainText('Money / bank · 1 place');
  await expect(ownNote.getByRole('button', { name: 'Save to My lists' })).toHaveCount(0);

  const fresh = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const other = await fresh.newPage();
  await other.goto(url);
  const note = other.locator('#search-note');
  await expect(note).toContainText('Money / bank · 1 place');
  expect(await savedLists(other)).toEqual([]);
  await note.getByRole('button', { name: 'Save to My lists' }).click();
  await expect(note).toContainText('Saved to My lists');
  expect(await savedLists(other)).toMatchObject([{ name: 'Money / bank', placeIds: ['sbi'] }]);
  await fresh.close();
});

test('a shared list fades other places, keeps Back working and closes', async ({ page }) => {
  await page.goto(link);
  const note = page.locator('#search-note');
  await expect(note).toContainText(`${name} · 3 places`);
  await expect(page.locator('.fallback-label:not(.fallback-label-faded)')).toHaveCount(ids.length);

  // A place opened from the list keeps the list, and closing it returns to the list's address.
  await page.evaluate(() => { location.hash = '#sbi'; });
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toBeVisible();
  await popup.getByRole('button', { name: 'Close popup' }).click();
  await expect(popup).toHaveCount(0);
  expect(page.url()).toContain(link);
  await expect(note).toBeVisible();

  await note.getByRole('button', { name: `Close ${name}` }).click();
  await expect(note).toBeHidden();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.fallback-label-faded')).toHaveCount(0);
  expect(await savedLists(page)).toEqual([]);

  await page.goBack();
  await expect(note).toContainText(`${name} · 3 places`);
});

test('a link with missing places opens the rest, and saving keeps my list of the same name', async ({ page }) => {
  await page.goto('/#list=Trip/sbi');
  const note = page.locator('#search-note');
  await note.getByRole('button', { name: 'Save to My lists' }).click();
  await page.evaluate(() => { location.hash = '#list=Trip/main-building,not-a-place'; });
  await expect(note).toContainText('Trip · 1 place · 1 place skipped, no longer on the map');
  await note.getByRole('button', { name: 'Save to My lists' }).click();
  await expect(note).toContainText('Saved to My lists as "Trip (2)"');
  expect(await savedLists(page)).toMatchObject([
    { name: 'Trip', placeIds: ['sbi'] },
    { name: 'Trip (2)', placeIds: ['main-building'] },
  ]);

  await page.evaluate(() => { location.hash = '#list=Trip'; });
  await expect(page.locator('#place-notice')).toContainText('This list link is incomplete');
  await expect(note).toBeHidden();
});

test('a shared list opens and saves without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
  await page.goto(link);
  const card = page.locator('#no-webgl-pin');
  await expect(card.getByRole('heading', { name })).toBeFocused();
  await expect(card.getByRole('listitem')).toHaveCount(ids.length);
  await card.getByRole('button', { name: 'Save to My lists' }).click();
  await expect(card).toContainText('Saved to My lists');
  expect(await savedLists(page)).toMatchObject([{ name, placeIds: ids }]);
  await card.getByRole('button', { name: 'State Bank of India' }).click();
  await expect(card).toBeHidden();
  await page.goBack();
  await expect(card.getByRole('heading', { name })).toBeVisible();
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toBeHidden();
  await expect(page).toHaveURL('/');
});
