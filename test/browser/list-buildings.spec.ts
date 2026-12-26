import { expect, test, type Page } from '@playwright/test';

const ring = [[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]];
const building = (name: string, osm: string, dx = 0) =>
  ({ name, osm, geometry: { type: 'Polygon', coordinates: [ring.map(([x, y]) => [x! + dx, y])] } });
const blocks = [building('Bose Block', 'way/12'), building('Raman Block', 'way/13', 0.002)];
const id = 'building/way/12';
const link = `/#list=First%20week/${encodeURIComponent(id)},sbi`;

test.use({ viewport: { width: 390, height: 800 } });

let requests = 0;
/** What buildings.json answers with. Undefined fails, like without a connection. */
let served: unknown;

test.beforeEach(async ({ context, page, baseURL }) => {
  requests = 0;
  served = blocks;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.endsWith('/buildings.json')) {
      requests += 1;
      return served ? route.fulfill({ json: served }) : route.abort();
    }
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
  await page.addInitScript(() => { window.print = () => { document.title = 'printed'; }; });
});

async function withoutMap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
}

const savedIds = (page: Page): Promise<string[][]> => page.evaluate(() =>
  JSON.parse(localStorage.getItem('naksha.named-lists.v1') ?? '[]').map((list: { placeIds: string[] }) => list.placeIds));

const save = (page: Page, placeIds: string[]) => page.addInitScript((ids) => {
  localStorage.setItem('naksha.named-lists.v1', JSON.stringify([{ id: '1', name: 'Trip', placeIds: ids }]));
}, placeIds);

async function openMyList(page: Page) {
  const more = page.locator('#more-button');
  if (await more.getAttribute('aria-expanded') === 'false') await more.click();
  await page.getByRole('button', { name: 'List of places' }).click();
  const dialog = page.locator('#place-list');
  await dialog.locator('summary').press('Enter');
  return dialog;
}

for (const view of ['map', 'text view'] as const) {
  const card = (page: Page) => page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-pin');

  test(`a building goes in a list with the keyboard and opens from it after a reload in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.goto(`/#${id}`);
    const add = card(page).getByRole('button', { name: 'Add to list' });
    await add.press('Enter');
    await page.getByRole('button', { name: 'New list' }).press('Enter');
    await page.keyboard.type('Trip');
    await page.keyboard.press('Enter');
    const box = page.getByRole('checkbox', { name: 'Trip' });
    await expect(box).toBeFocused();
    await box.press('Space');
    await page.getByRole('button', { name: 'Done' }).press('Enter');
    await expect(add).toBeFocused();
    expect(await savedIds(page)).toEqual([[id]]);

    await page.goto('/');
    await page.reload();
    const dialog = await openMyList(page);
    await dialog.getByRole('button', { name: 'Bose Block' }).press('Enter');
    await expect(card(page).getByRole('heading', { name: 'Bose Block' })).toBeVisible();
    await expect(page).toHaveURL(`/#${id}`);
  });

  test(`a shared list shows, saves and prints its building in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.goto(link);
    const note = page.locator(view === 'map' ? '#search-note' : '#no-webgl-pin');
    await expect(note).toContainText('First week · 2 places');
    await expect(note).not.toContainText('loading');
    await expect(note).not.toContainText('skipped');
    await note.getByRole('button', { name: 'Save to My lists' }).click();
    expect(await savedIds(page)).toEqual([[id, 'sbi']]);

    await note.getByRole('button', { name: 'Print this list' }).click();
    const picker = page.locator('#print-picker');
    await expect(picker).toContainText('2 places selected');
    await expect(picker.getByRole('checkbox', { name: 'Bose Block' })).toBeChecked();
    await picker.locator('.print-confirm').click();
    await expect(page).toHaveTitle('printed', { timeout: 40_000 });
    await expect(page.locator('.print-index')).toContainText('Other buildings');
    await expect(page.locator('.print-index')).toContainText('2. Bose Block');
    await expect(page.locator('.print-map svg').last().locator('text')).toHaveText(['1', '2']);

    // The next print of everything doesn't keep the list's building.
    await page.evaluate(() => { location.hash = ''; });
    await page.keyboard.press('ControlOrMeta+p');
    await expect(picker.getByRole('checkbox', { name: 'Bose Block' })).toHaveCount(0);
    await picker.locator('.print-cancel').click();

    await page.evaluate((hash) => { location.hash = hash; }, link.slice(1));
    // On the map it's a button with its name. The text view has it in the card.
    await page.locator('.list-building, #no-webgl-pin li button').filter({ hasText: 'Bose Block' }).click();
    await expect(card(page).getByRole('heading', { name: 'Bose Block' })).toBeVisible();
    await expect(page).toHaveURL(`/#${id}`);
    await page.goBack();
    await expect(note).toContainText('First week · 2 places');
  });

  test(`a failed load says so, removes nothing and is retried in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await save(page, [id, 'sbi']);
    served = undefined;
    await page.goto(link);
    const note = page.locator(view === 'map' ? '#search-note' : '#no-webgl-pin');
    await expect(note).toContainText("First week · 2 places · 1 couldn't load, open the list again to retry");
    const dialog = await openMyList(page);
    await expect(dialog).toContainText("This building couldn't load. Open the list again to retry.");
    await expect(dialog.getByRole('button', { name: 'State Bank of India' }).first()).toBeVisible();
    expect(await savedIds(page)).toEqual([[id, 'sbi']]);

    served = blocks;
    await dialog.getByRole('button', { name: 'Close' }).click();
    await (await openMyList(page)).getByRole('button', { name: 'Bose Block' }).click();
    await expect(card(page).getByRole('heading', { name: 'Bose Block' })).toBeVisible();
  });

  test(`a building that is gone is only skipped once the buildings have loaded in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    served = [blocks[1]];
    await page.goto(link);
    const note = page.locator(view === 'map' ? '#search-note' : '#no-webgl-pin');
    await expect(note).toContainText('First week · 1 place · 1 place skipped, no longer on the map');
    await page.evaluate((hash) => { location.hash = hash; }, `list=Gone/${encodeURIComponent(id)}`);
    await expect(page.locator('#place-notice')).toContainText('None of the places in "Gone" are on the map any more.');
  });
}

test('buildings only load for lists that have one', async ({ page }) => {
  await save(page, ['sbi']);
  await page.goto('/#list=Banks/sbi');
  await expect(page.locator('#search-note')).toContainText('Banks · 1 place');
  const dialog = await openMyList(page);
  await expect(dialog.getByRole('button', { name: 'State Bank of India' }).first()).toBeVisible();
  expect(requests).toBe(0);
});

test('a building that is a place now opens the place, without a duplicate', async ({ page }) => {
  // The library's outline, as if it was saved before the library was in the directory.
  await save(page, ['building/way/289730185', 'central-library']);
  await page.goto('/');
  const dialog = await openMyList(page);
  await expect(dialog.locator('.my-lists li')).toHaveCount(1);
  expect(requests).toBe(0);
});
