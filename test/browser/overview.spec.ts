import { expect, test, type Page } from '@playwright/test';
import { CAMPUS_CENTER, MAP_BOUNDS } from '../../src/campus.ts';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';
import { formatDigipin } from '../../src/digipin.ts';
import { formatPinHash, pinAt } from '../../src/dropped-pin.ts';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">
  <path class="campus-boundary" d="M0 0 1 1Z"/>
  <path class="campus-roads" d="M0 0 1 1"/>
  <path class="campus-paths" d="M0 0 1 1"/>
  <g class="campus-buildings"><path d="M0 0 1 1Z"/></g>
</svg>`;
const features = [
  { name: 'Campus Road', osm: 'way/10', kind: 'Road', geometry: { type: 'MultiLineString', coordinates: [
    [[77.894, 29.866], [77.895, 29.865]], [[77.897, 29.865], [77.898, 29.866]],
  ] } },
  { name: 'Campus Shop', osm: 'node/20', kind: 'Landmark', geometry: { type: 'Point', coordinates: [77.896, 29.866] } },
];
const building = { name: 'Lab Block', osm: 'relation/12', geometry: { type: 'Polygon', coordinates: [
  [[77.895, 29.865], [77.897, 29.865], [77.896, 29.867], [77.895, 29.865]],
  [[77.8958, 29.8655], [77.8962, 29.8655], [77.896, 29.866], [77.8958, 29.8655]],
] } };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (get, target, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, target, args),
    });
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await page.route('**/map-search.json', route => route.fulfill({ json: features }));
  await page.route('**/buildings.json', route => route.fulfill({ json: [building] }));
  await page.route('**/campus.svg', route => route.fulfill({ body: svg }));
});

async function choose(page: Page, name: string) {
  const input = page.locator('#place-search');
  await input.focus();
  await input.fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().tap();
}

test('2D search switches between roads, points and places and follows Back and Clear', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const road = map.locator('.overview-feature .route');
  await expect(map).toBeVisible();
  await choose(page, 'Campus Road');
  await expect(road).toHaveCount(2);
  await expect(card).toContainText('Campus Road');
  await page.setViewportSize({ width: 844, height: 390 });
  for (const section of await road.all()) await expect(section).toBeInViewport({ ratio: 1 });
  await choose(page, 'Campus Shop');
  await expect(road).toHaveCount(0);
  await expect(map.locator('.halo')).toBeVisible();
  await expect(card).toContainText('Campus Shop');
  await page.goBack();
  await expect(card).toContainText('Campus Road');
  await expect(road).toHaveCount(2);
  await choose(page, 'Mahatma Gandhi Central Library');
  await expect(map.locator('.selection-ring')).toBeVisible();
  await expect(map.locator('.overview-feature')).toHaveCount(0);
  await expect(card).toBeHidden();
  await choose(page, 'Campus Road');
  await expect(map.locator('.selection-ring')).toHaveCount(0);
  await page.locator('#place-search-clear').tap();
  await expect(card).toBeHidden();
  await expect(road).toHaveCount(0);
  await page.goBack();
  await expect(road).toHaveCount(2);
  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(road).toHaveCount(0);
});

test('a linked courtyard fits on load, allows zoom and returns with the details', async ({ page }) => {
  await page.goto('/?date=2026-12-20#building/relation/12');
  const map = page.locator('.campus-overview > svg');
  const outline = map.locator('.overview-feature .outline');
  await expect(outline).toHaveAttribute('d', /^M[^Z]+ZM[^Z]+Z$/);
  await expect(outline).toHaveCSS('fill-rule', 'evenodd');
  const fitted = await map.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).tap();
  await expect(map).not.toHaveAttribute('viewBox', fitted!);
  await page.locator('#no-webgl-pin').getByRole('button', { name: 'Close' }).tap();
  await expect(outline).toHaveCount(0);
  await expect(page).toHaveURL('/?date=2026-12-20');
  await page.goBack();
  await expect(outline).toBeVisible();
  await expect(page.locator('#no-webgl-pin')).toContainText('Lab Block');
});

test('a late overview shows the latest selection, even without a hash', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await choose(page, 'Lab Block');
  await choose(page, 'Campus Shop');
  release();
  await expect(page.locator('.overview-feature .halo')).toBeVisible();
  await expect(page.locator('.overview-feature .outline')).toHaveCount(0);
  await expect(page.locator('#no-webgl-pin')).toContainText('Campus Shop');
});

test('a missing overview keeps the feature card and OSM link usable', async ({ page }) => {
  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await choose(page, 'Campus Road');
  await expect(page.locator('.campus-overview')).toHaveCount(0);
  await expect(page.locator('#no-webgl-pin a.place-osm')).toHaveAttribute('href', 'https://www.openstreetmap.org/way/10');
});

test('a shared list highlights and frames dots, syncs with filters, selection, Close and Back/Forward', async ({ page }) => {
  const listHash = '/#list=Campus%20walk/main-building,central-library,sbi';
  await page.goto(listHash);
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const note = card.getByRole('status');
  await expect(map).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  const dimmedCount = await map.locator('circle.dimmed').count();
  expect(dimmedCount).toBeGreaterThan(0);
  await expect(note).toContainText('Campus walk · 3 places');

  // Frames the list closer than the whole campus and still allows manual zoom afterwards.
  const wholeCampusWidth = campusWidth;
  const fittedViewBox = await map.getAttribute('viewBox');
  expect(fittedViewBox).toBeTruthy();
  const [, , fittedW] = fittedViewBox!.split(' ').map(Number);
  expect(fittedW!).toBeLessThan(wholeCampusWidth);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).tap();
  await expect(map).not.toHaveAttribute('viewBox', fittedViewBox!);

  // Category filter updates both hidden count and visible list dots.
  await page.locator('#text-category-filters').getByRole('button', { name: 'Categories' }).tap();
  await page.locator('#text-category-filters').getByRole('checkbox', { name: /Services/ }).uncheck();
  await expect(note).toContainText('Campus walk · 3 places · 1 hidden by your filters');
  await expect(map.locator('circle.list-member:visible')).toHaveCount(2);
  await page.locator('#text-category-filters').getByRole('checkbox', { name: /Services/ }).check();
  await expect(note).toHaveText('Campus walk · 3 places');

  // Selecting a place clears list dimming and highlights that single place; Back restores the list.
  await card.getByRole('button', { name: 'State Bank of India' }).tap();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);
  await expect(map.locator('.selection-ring')).toBeVisible();
  await page.goBack();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  await expect(note).toContainText('Campus walk · 3 places');

  // Closing the list clears highlights; Back restores them, Forward clears again.
  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);
  await page.goBack();
  await expect(map.locator('circle.list-member')).toHaveCount(3);
  await page.goForward();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
});

test('a pre-load shared list highlights once the delayed overview finishes loading', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  await page.goto('/#list=Late%20list/main-building,sbi', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#no-webgl-pin').getByRole('heading', { name: 'Late list' })).toBeVisible();
  release();
  const map = page.locator('.campus-overview > svg');
  await expect(map.locator('circle.list-member')).toHaveCount(2);
  expect(await map.locator('circle.dimmed').count()).toBeGreaterThan(0);
});

test('Show on map in My lists works when campus.svg loads and stays hidden when it fails', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('naksha.named-lists.v1', JSON.stringify([
      { id: 'list-1', name: 'My spots', placeIds: ['main-building', 'sbi'] },
    ]));
  });
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  await expect(map).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('button', { name: 'List of places' }).tap();
  const dialog = page.locator('#place-list');
  await dialog.locator('summary').click();
  await dialog.getByRole('button', { name: 'Show on map: My spots' }).tap();
  await expect(page.locator('#no-webgl-pin').getByRole('heading', { name: 'My spots' })).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(2);

  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('button', { name: 'List of places' }).tap();
  await dialog.locator('summary').click();
  await expect(dialog.getByRole('button', { name: 'Show on map: My spots' })).toHaveCount(0);
});

test('a shared #pin link renders, frames, renames, removes, and follows Back/Forward (including delayed overview)', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  const pin = { ...pinAt(CAMPUS_CENTER)!, name: 'Meet here' };
  await page.goto('/' + formatPinHash(pin), { waitUntil: 'domcontentloaded' });
  const card = page.locator('#no-webgl-pin');
  await expect(card.getByRole('heading', { name: 'Meet here' })).toBeVisible();
  release();

  const map = page.locator('.campus-overview > svg');
  const pinMarker = map.locator('.overview-pin');
  await expect(pinMarker).toBeVisible();
  await expect(pinMarker.locator('title')).toHaveText('Meet here');
  const fittedViewBox = await map.getAttribute('viewBox');
  expect(fittedViewBox).toBeTruthy();
  const [, , fittedW] = fittedViewBox!.split(' ').map(Number);
  expect(fittedW!).toBeLessThan(campusWidth);

  // Renaming updates both the card and the pin tooltip.
  await card.getByRole('button', { name: 'Change name' }).tap();
  await card.getByLabel('Pin name (optional)').fill('Gate 1');
  await card.getByRole('button', { name: 'Save name' }).tap();
  await expect(card.getByRole('heading', { name: 'Gate 1' })).toBeVisible();
  await expect(pinMarker.locator('title')).toHaveText('Gate 1');

  // Remove pin clears card and marker; Back restores, Forward clears.
  await card.getByRole('button', { name: 'Remove pin' }).tap();
  await expect(card).toBeHidden();
  await expect(pinMarker).toHaveCount(0);
  await page.goBack();
  await expect(pinMarker).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Gate 1' })).toBeVisible();
  await page.goForward();
  await expect(pinMarker).toHaveCount(0);

  // Back restores, then Escape clears both card and marker.
  await page.goBack();
  await expect(pinMarker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(pinMarker).toHaveCount(0);
});

test('searching a DIGIPIN frames the pin, and a pin outside campus.svg keeps only the text card', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const pinMarker = map.locator('.overview-pin');
  await expect(map).toBeVisible();

  const inside = pinAt(CAMPUS_CENTER)!;
  const input = page.locator('#place-search');
  await input.focus();
  await input.fill(formatDigipin(inside.code));
  await page.getByRole('option', { name: /DIGIPIN/i }).first().tap();
  await expect(card).toContainText(formatDigipin(inside.code));
  await expect(pinMarker).toBeVisible();

  // Valid MAP_BOUNDS pin outside campus.svg stays text-only without an SVG pin marker.
  const outside = pinAt([MAP_BOUNDS[0][0] + 0.001, CAMPUS_CENTER[1]])!;
  await page.goto('/' + formatPinHash({ ...outside, name: 'Outer spot' }));
  await expect(card.getByRole('heading', { name: 'Outer spot' })).toBeVisible();
  await expect(pinMarker).toHaveCount(0);
});

test('Drop a pin works on campus.svg, overrides dot taps, ignores drags, exits on Escape, and hides when SVG fails', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const card = page.locator('#no-webgl-pin');
  const pinMarker = map.locator('.overview-pin');
  await expect(map).toBeVisible();

  await page.getByRole('button', { name: 'More', exact: true }).tap();
  const dropButton = page.locator('#drop-pin-button');
  await expect(dropButton).toBeVisible();
  await dropButton.tap();
  await expect(dropButton).toHaveAttribute('aria-pressed', 'true');
  await expect(map).toHaveClass(/drop-pin-mode/);

  // Escape cancels drop mode without dropping a pin.
  await page.keyboard.press('Escape');
  await expect(dropButton).toHaveAttribute('aria-pressed', 'false');
  await expect(map).not.toHaveClass(/drop-pin-mode/);
  await expect(pinMarker).toHaveCount(0);

  // Re-enter drop mode and drag across the map: must not drop a pin.
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await dropButton.tap();
  const box = (await map.boundingBox())!;
  const startX = box.x + box.width * 0.4;
  const startY = box.y + box.height * 0.4;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 40, startY + 25, { steps: 4 });
  await page.mouse.up();
  await expect(pinMarker).toHaveCount(0);
  await expect(dropButton).toHaveAttribute('aria-pressed', 'true');

  // Tapping right on a visible place dot drops a pin instead of opening that place.
  const dotBox = (await map.locator('circle').first().boundingBox())!;
  await page.mouse.click(dotBox.x + dotBox.width / 2, dotBox.y + dotBox.height / 2);
  await expect(pinMarker).toBeVisible();
  await expect(card).toContainText('Dropped pin');
  await expect(page.locator('#no-webgl-place-details')).toBeHidden();
  await expect(dropButton).toHaveAttribute('aria-pressed', 'false');

  // When campus.svg fails to load, Drop a pin stays hidden.
  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await expect(page.locator('#drop-pin-button')).toBeHidden();
});

test('Show all search results works on campus.svg, syncs with filters, selections, Escape, Clear, and Back/Forward', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const input = page.locator('#place-search');
  const note = page.locator('#search-note');
  const printResults = note.getByRole('button', { name: 'Print results' });
  const clearNote = note.getByRole('button', { name: 'Clear' });
  await expect(map).toBeVisible();

  // Search "institute" (Central Building Research Institute [Academic] and Institute Hospital [Health]).
  await input.focus();
  await input.fill('institute');
  const showAll = page.getByRole('option', { name: 'Show all 2 on the map' });
  await expect(showAll).toBeVisible();
  await showAll.tap();

  await expect(map.locator('circle.list-member')).toHaveCount(2);
  expect(await map.locator('circle.dimmed').count()).toBeGreaterThan(0);
  const fittedViewBox = await map.getAttribute('viewBox');
  expect(fittedViewBox).toBeTruthy();
  const [, , fittedW] = fittedViewBox!.split(' ').map(Number);
  expect(fittedW!).toBeLessThan(campusWidth);
  await expect(note).toBeVisible();
  await expect(note).toContainText('Showing 2 places for "institute"');
  await expect(printResults).toBeVisible();
  await expect(clearNote).toBeVisible();

  // Category filter updates hidden count and hides Print results at 0 visible matches.
  const filters = page.locator('#text-category-filters');
  await filters.getByRole('button', { name: 'Categories' }).tap();
  const health = filters.getByRole('checkbox', { name: /Health/ });
  const academic = filters.getByRole('checkbox', { name: /Academic/ });
  await health.uncheck();
  await expect(note).toContainText('Showing 1 of 2, 1 is hidden by your filters');
  await expect(map.locator('circle.list-member:visible')).toHaveCount(1);
  await expect(printResults).toBeVisible();

  await academic.uncheck();
  await expect(note).toContainText('Showing 0 of 2, 2 are hidden by your filters');
  await expect(map.locator('circle.list-member:visible')).toHaveCount(0);
  await expect(printResults).toBeHidden();

  await health.check();
  await academic.check();
  await expect(note).toContainText('Showing 2 places for "institute"');
  await expect(printResults).toBeVisible();

  // Clear button on #search-note resets highlight.
  await clearNote.tap();
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);

  // Opening a place from the search replaces an active highlight, and Back restores the place.
  await choose(page, 'Mahatma Gandhi Central Library');
  await expect(map.locator('.selection-ring')).toBeVisible();
  await input.focus();
  await input.fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await expect(map.locator('.selection-ring')).toHaveCount(0);
  await expect(map.locator('circle.list-member')).toHaveCount(2);
  await expect(note).toBeVisible();

  await page.goBack();
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('.selection-ring')).toBeVisible();

  // Escape from outside the search box undoes one thing at a time: drop mode first, then highlight.
  await input.focus();
  await input.fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await expect(note).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.locator('#drop-pin-button').tap();
  await expect(page.locator('#drop-pin-button')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Escape');
  await expect(page.locator('#drop-pin-button')).toHaveAttribute('aria-pressed', 'false');
  await expect(note).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(2);

  await page.keyboard.press('Escape');
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);

  // With the search dropdown open, first Escape closes dropdown only; second clears highlight.
  await input.focus();
  await input.fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await input.focus();
  await input.dispatchEvent('keydown', { key: 'ArrowDown' });
  await expect(page.locator('#place-search-results')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#place-search-results')).toBeHidden();
  await expect(note).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);

  // Opening a shared list replaces an active search highlight.
  await input.focus();
  await input.fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await expect(note).toBeVisible();
  await page.evaluate(() => {
    location.hash = '#list=Campus%20walk/main-building,sbi';
  });
  await expect(note).toBeHidden();
  await expect(page.locator('#no-webgl-pin').getByRole('heading', { name: 'Campus walk' })).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(2);

  // Typing a new query or clearing the search box resets an active highlight.
  await input.focus();
  await input.fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await expect(note).toBeVisible();
  await page.locator('#place-search-clear').tap();
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);

  // Searching a query with a missing SVG hides "Show all".
  await page.route('**/campus.svg', route => route.fulfill({ status: 404 }));
  await page.goto('/');
  await input.focus();
  await input.fill('institute');
  await expect(page.getByRole('option', { name: /Institute Hospital/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Show all/ })).toHaveCount(0);
});

test('Show all appears once a delayed campus.svg finishes loading', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/campus.svg', async route => {
    await pending;
    await route.fulfill({ body: svg });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const input = page.locator('#place-search');
  await input.focus();
  await input.fill('institute');
  await expect(page.getByRole('option', { name: /Institute Hospital/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Show all/ })).toHaveCount(0);

  release();
  await expect(page.getByRole('option', { name: 'Show all 2 on the map' })).toBeVisible();
});

test('dropping a pin replaces an active search highlight on the 2D overview', async ({ page }) => {
  await page.goto('/');
  const map = page.locator('.campus-overview > svg');
  const note = page.locator('#search-note');
  await expect(map).toBeVisible();

  await page.locator('#place-search').focus();
  await page.locator('#place-search').fill('institute');
  await page.getByRole('option', { name: 'Show all 2 on the map' }).tap();
  await expect(note).toBeVisible();
  await expect(map.locator('circle.list-member')).toHaveCount(2);

  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.locator('#drop-pin-button').tap();
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);

  await expect(map.locator('.overview-pin')).toBeVisible();
  await expect(note).toBeHidden();
  await expect(map.locator('circle.list-member')).toHaveCount(0);
  await expect(map.locator('circle.dimmed')).toHaveCount(0);
});

test('Open now and Open at filter directory, List of places, Search, and 2D overview dots in text view', async ({ page }) => {
  // Sunday 2026-12-20 at 10:00 IST: State Bank of India is closed on Sunday, Central Library is open.
  await page.clock.install({ time: new Date('2026-12-20T10:00:00+05:30') });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('/');
  await expect(page.locator('#no-webgl')).toBeVisible();
  const openNow = page.getByRole('button', { name: 'Open now' });
  await expect(openNow).toBeVisible();
  await expect(openNow).toHaveAttribute('aria-pressed', 'false');

  const sbiDot = page.locator('.campus-overview circle').filter({ has: page.locator('title', { hasText: 'State Bank of India' }) });
  const libDot = page.locator('.campus-overview circle').filter({ has: page.locator('title', { hasText: 'Mahatma Gandhi Central Library' }) });
  await expect(sbiDot).toBeVisible();
  await expect(libDot).toBeVisible();

  await openNow.click();
  await expect(openNow).toHaveAttribute('aria-pressed', 'true');

  // 1. Text directory hides closed SBI while keeping open Central Library
  await expect(page.locator('#places-list li:visible')).toHaveText([
    'Mahatma Gandhi Central Library',
    'Institute Hospital',
  ]);

  // 2. List of places hides closed SBI
  await page.getByRole('button', { name: 'List of places' }).click();
  const listDialog = page.getByRole('dialog', { name: 'List of places' });
  await expect(listDialog).not.toContainText('State Bank of India');
  await expect(listDialog).toContainText('Mahatma Gandhi Central Library');
  await listDialog.locator('.place-list-close').click();

  // 3. Open search results update live without retyping the query
  const searchInput = page.locator('#place-search');
  await searchInput.fill('');
  await searchInput.fill('State Bank of India');
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toHaveCount(0);
  await openNow.click();
  await expect(openNow).toHaveAttribute('aria-pressed', 'false');
  await searchInput.fill('');
  await searchInput.fill('State Bank of India');
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toBeVisible();
  await searchInput.press('Escape');
  await openNow.click();
  await expect(openNow).toHaveAttribute('aria-pressed', 'true');
  await searchInput.fill('');
  await searchInput.fill('State Bank of India');
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toHaveCount(0);
  await searchInput.fill('');

  // 4. 2D campus overview SVG dot for closed SBI is hidden while open library dot stays visible,
  //    and Drop a pin remains visible on the 2D overview
  await expect(sbiDot).toBeHidden();
  await expect(libDot).toBeVisible();
  const dropPin = page.getByRole('button', { name: 'Drop a pin' });
  await expect(dropPin).toBeVisible();

  // Toggling Open now OFF restores SBI across all surfaces and keeps Drop a pin visible
  await openNow.click();
  await expect(openNow).toHaveAttribute('aria-pressed', 'false');
  await expect(dropPin).toBeVisible();
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeVisible();
  await expect(sbiDot).toBeVisible();
});

test('Open at custom time selection, reset, and live updates across opening and closing times', async ({ page }) => {
  // Monday 2026-12-21 at 09:59:50 IST: SBI opens at 10:00 and closes at 16:00.
  await page.clock.install({ time: new Date('2026-12-21T09:59:50+05:30') });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('/');
  await expect(page.locator('#no-webgl')).toBeVisible();
  const openNow = page.getByRole('button', { name: 'Open now' });
  await openNow.click();
  await expect(openNow).toHaveAttribute('aria-pressed', 'true');

  const searchInput = page.locator('#place-search');
  await searchInput.fill('');
  await searchInput.fill('State Bank of India');
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toHaveCount(0);
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeHidden();

  // Advance clock past 10:00 opening time: directory and open search results update live without retyping
  await page.clock.fastForward(25_000);
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeVisible();
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toBeVisible();

  // Advance clock past 16:00 closing time: SBI closes again across directory and open search
  await page.clock.fastForward('06:01:00');
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeHidden();
  await expect(page.getByRole('option', { name: /State Bank of India/ })).toHaveCount(0);
  await searchInput.fill('');

  // Pick a custom time with Open at when SBI is open (Tuesday 2026-12-22 11:00 IST, >= openAtInput.min)
  const openAt = page.getByRole('button', { name: 'Open at…' });
  await openAt.click();
  const openAtInput = page.getByLabel('Date & time (IST)');
  await openAtInput.fill('2026-12-22T11:00');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.locator('#open-at-banner')).toBeVisible();
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeVisible();

  // Pick a custom time with Open at when SBI is closed (Sunday 2026-12-27 10:00 IST, >= openAtInput.min)
  await openAt.click();
  await openAtInput.fill('2026-12-27T10:00');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeHidden();

  // Resetting Open at returns to live clock with filter cleared
  await page.getByRole('button', { name: 'Reset to now' }).tap();
  await expect(page.locator('#open-at-banner')).toBeHidden();
  await expect(openNow).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#places-list').getByRole('button', { name: 'State Bank of India' })).toBeVisible();
});
