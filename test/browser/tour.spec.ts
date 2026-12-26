import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { ScreenRect } from '../../src/popup-placement.ts';
import { freeArea } from '../../src/tour-camera.ts';

const tourStops = JSON.parse(readFileSync(new URL('../../data/tour.json', import.meta.url), 'utf8')) as { placeId: string; title: string }[];
const placeNames = new Map((JSON.parse(readFileSync(new URL('../../data/places.geojson', import.meta.url), 'utf8')) as {
  features: { properties: { id: string; name: string } }[];
}).features.map(({ properties }) => [properties.id, properties.name]));
const sizes = [[1280, 800], [740, 360], [360, 740]] as const;

// Stops are framed at once and the map doesn't keep turning, which is slow to draw without a GPU.
// One test below flies, to cover the animated camera.
test.use({ reducedMotion: 'reduce' });

const position = (page: Page) => page.locator('#tour-position');
// A slow runner may reach the 8-second step to the next stop, so the stop number isn't checked.
const stopped = /^Stopped\. Stop \d of 8$/;
const playing = /^Stop \d of 8$/;

async function startTour(page: Page, width: number, height: number, stop = 1): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/?tour=${stop}`);
  await expect(page.locator('#tour-title')).toHaveText(tourStops[stop - 1]!.title);
  await expect(page.locator('#campus-tour')).toBeVisible();
}

/** Where a place's dot is on screen: its label is anchored there, even while the label itself is hidden. */
async function dotOf(page: Page, name: string): Promise<{ x: number; y: number }> {
  return page.locator('.fallback-label').filter({ hasText: new RegExp(`^${name}$`) }).evaluate((label: HTMLElement) => {
    const map = document.querySelector('#map')!.getBoundingClientRect();
    return { x: map.left + parseFloat(label.style.left), y: map.top + parseFloat(label.style.top) };
  });
}

/** The current stop's dot against the title card, Categories and the tour card. */
async function stopPlacement(page: Page, name: string) {
  const dot = await dotOf(page, name);
  const cards = await page.evaluate(() => ['.map-tools', 'body > .legend-card', '#campus-tour'].flatMap((selector) => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element || element.hidden) return [];
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return [{ selector, left, top, right, bottom }];
  }));
  const { width, height } = page.viewportSize()!;
  const free: ScreenRect = freeArea(cards, { width, height });
  const dotRadius = 10;
  return {
    inFreeArea: dot.x >= free.left && dot.x <= free.right && dot.y >= free.top && dot.y <= free.bottom,
    centred: Math.abs(dot.x - (free.left + free.right) / 2) <= 2 && Math.abs(dot.y - (free.top + free.bottom) / 2) <= 2,
    underCards: cards.filter((card) => dot.x > card.left - dotRadius && dot.x < card.right + dotRadius
      && dot.y > card.top - dotRadius && dot.y < card.bottom + dotRadius).map((card) => card.selector),
    dot, free,
  };
}

const centredStop = { inFreeArea: true, centred: true, underCards: [] };

/**
 * Since #339 there is a More button on a laptop too, where it folds the toolbar away. Only press it when
 * the button needed is hidden: then it is a phone's More menu.
 */
async function showToolbarButton(page: Page, name: string): Promise<void> {
  if (!await page.getByRole('button', { name, exact: true }).isVisible()) await page.getByRole('button', { name: 'More', exact: true }).click();
}

/** Whether the card, its title and its controls are whole on screen and below the title card. */
async function cardFits(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const card = box('#campus-tour');
    const inCard = (part: DOMRect) => part.top >= card.top && part.bottom <= card.bottom;
    return {
      onScreen: card.top >= 0 && card.bottom <= innerHeight,
      belowTitleCard: card.top >= box('.map-tools').bottom,
      titleShown: inCard(box('#tour-title')),
      controlsShown: inCard(box('#campus-tour > div:last-child')),
      someDescriptionShown: box('#tour-description').height >= 16,
    };
  });
}
const fittingCard = { onScreen: true, belowTitleCard: true, titleShown: true, controlsShown: true, someDescriptionShown: true };

for (const [width, height] of sizes) {
  test(`at ${width}×${height} the card sits at the bottom clear of the credit and fits on screen, and every stop is centred in the free map`, async ({ page }) => {
    await startTour(page, width, height);
    await page.getByRole('button', { name: 'Pause campus tour' }).click();

    const card = (await page.locator('#campus-tour').boundingBox())!;
    // Held at the bottom, however long the description: just above the credit on a phone.
    expect(card.y + card.height).toBeLessThanOrEqual(height);
    expect(card.y + card.height).toBeGreaterThan(height - 60);
    const credit = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
    const overlaps = credit.x < card.x + card.width && credit.x + credit.width > card.x
      && credit.y < card.y + card.height && credit.y + credit.height > card.y;
    expect(overlaps, `credit ${JSON.stringify(credit)} under the card ${JSON.stringify(card)}`).toBe(false);

    for (const stop of tourStops) {
      await expect(page.locator('#tour-title')).toHaveText(stop.title);
      // A long description scrolls inside the card, so its top isn't cut off on a low screen like 740×360.
      expect(await cardFits(page), stop.title).toEqual(fittingCard);
      await expect.poll(() => stopPlacement(page, placeNames.get(stop.placeId)!), { message: stop.title }).toMatchObject(centredStop);
      await page.getByRole('button', { name: 'Next tour stop' }).click();
    }
  });
}

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('flies to a stop, aims again when a card grows on the way, and turns around the stop', async ({ page }) => {
    // Here the stop is far from the middle of the map, so turning around the middle would carry it off.
    await startTour(page, 1024, 600);
    await page.getByRole('button', { name: 'Pause campus tour' }).click();
    await page.getByRole('button', { name: 'Next tour stop' }).click();
    // While the map flies, a notice makes the title card taller.
    await page.evaluate(() => {
      const notice = document.querySelector<HTMLElement>('#place-notice')!;
      notice.textContent = 'A notice that arrives while the map is flying to the next stop.';
      notice.hidden = false;
    });
    const name = placeNames.get(tourStops[1]!.placeId)!;
    await expect(page.locator('#tour-title')).toHaveText(tourStops[1]!.title);
    await expect.poll(() => stopPlacement(page, name)).toMatchObject(centredStop);

    // The map turning shows in the other dots, which move around the stop.
    const otherDots = () => page.locator('.fallback-label').evaluateAll((labels: HTMLElement[], stop) =>
      labels.filter((label) => label.textContent !== stop).map((label) => ({ x: parseFloat(label.style.left), y: parseFloat(label.style.top) })), name);
    const facing = await otherDots();
    await page.getByRole('button', { name: 'Play campus tour' }).click();
    await expect.poll(async () => Math.max(...(await otherDots()).map(({ x, y }, i) => Math.hypot(x - facing[i]!.x, y - facing[i]!.y))),
      { message: 'the map turns a few degrees' }).toBeGreaterThan(20);
    expect(await stopPlacement(page, name)).toMatchObject(centredStop);
  });
});

test('tour button is in title card and hidden in the no-WebGL view', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.title-card #tour-open')).toBeVisible();
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (get, el, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, el, args),
    });
  });
  await page.reload();
  await expect(page.locator('#no-webgl')).toBeVisible();
  await expect(page.locator('#tour-open')).toBeHidden();
});

test('Escape, the wheel, a drag and the place list each stop the tour, and Stop from the keyboard gives the focus back', async ({ page }) => {
  await startTour(page, 1280, 800);
  const play = page.getByRole('button', { name: 'Play campus tour' });
  const canvas = page.locator('#map canvas');

  await page.keyboard.press('Escape');
  await expect(position(page)).toHaveText(stopped);

  await play.click();
  await expect(position(page)).toHaveText(playing);
  await canvas.dispatchEvent('wheel', { deltaY: 100 });
  await expect(position(page)).toHaveText(stopped);

  await play.click();
  await expect(position(page)).toHaveText(playing);
  await canvas.dispatchEvent('mousedown', { button: 0, clientX: 600, clientY: 500 });
  await canvas.dispatchEvent('mousemove', { buttons: 1, clientX: 640, clientY: 520 });
  await canvas.dispatchEvent('mouseup', { button: 0, clientX: 640, clientY: 520 });
  await expect(position(page)).toHaveText(stopped);

  await play.click();
  await expect(position(page)).toHaveText(playing);
  await page.getByRole('button', { name: 'List of places' }).click();
  await page.getByRole('dialog', { name: 'List of places' }).getByRole('button', { name: 'Main Gate', exact: true }).click();
  await expect(position(page)).toHaveText(stopped);

  await page.locator('#tour-stop').press('Enter');
  await expect(page.locator('#campus-tour')).toBeHidden();
  await expect(page.locator('#tour-open')).toBeFocused();
});

test('leaves nothing on the map: after the tour, Post Office opens where it did before', async ({ page }) => {
  async function openPostOffice(): Promise<{ x: number; y: number }> {
    await showToolbarButton(page, 'List of places');
    await page.getByRole('button', { name: 'List of places' }).click();
    await page.getByRole('dialog', { name: 'List of places' }).getByRole('button', { name: 'Post Office', exact: true }).click();
    await expect(page.locator('.maplibregl-popup')).toBeVisible();
    // Once the popup has moved the map clear of the cards, the dot stays put. Each reading waits for two
    // drawn frames, so a busy machine that draws nothing between readings can't pass for a still map.
    let last = '';
    await expect.poll(async () => {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const now = JSON.stringify(await dotOf(page, 'Post Office'));
      const settled = now === last;
      last = now;
      return settled;
    }, { intervals: [250] }).toBe(true);
    return JSON.parse(last) as { x: number; y: number };
  }
  for (const [width, height] of [[1280, 800], [360, 740]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    // The test server has no background map tiles. The notice saying so makes the title card taller,
    // and the popup moves the map to stay clear of it. Measure both times with it there.
    await expect(page.locator('#map-status')).toBeVisible();
    const before = await openPostOffice();
    await page.keyboard.press('Escape');
    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);

    await showToolbarButton(page, 'Campus tour');
    await page.getByRole('button', { name: 'Campus tour', exact: true }).click();
    await page.getByRole('button', { name: 'Next tour stop' }).click();
    await expect.poll(() => stopPlacement(page, placeNames.get(tourStops[1]!.placeId)!)).toMatchObject(centredStop);
    await page.getByRole('button', { name: 'Stop campus tour' }).click();
    await expect(page.locator('#campus-tour')).toBeHidden();

    // Padding left behind would put it 100 px or more off.
    const after = await openPostOffice();
    expect(Math.abs(after.x - before.x), `${width}×${height} x`).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - before.y), `${width}×${height} y`).toBeLessThanOrEqual(1);
  }
});

test('on a phone, Stop pressed with the keyboard gives the focus back to Campus tour in the More menu', async ({ page }) => {
  // The menu closes while the tour runs and opens again for the focus.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Campus tour', exact: true }).press('Enter');
  await expect(page.locator('#title-panel')).toBeHidden();
  await expect(page.locator('#tour-pause')).toBeFocused();
  await page.locator('#tour-stop').press('Enter');
  await expect(page.locator('#campus-tour')).toBeHidden();
  await expect(page.locator('#tour-open')).toBeVisible();
  await expect(page.locator('#tour-open')).toBeFocused();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap or the start of a pinch on the map stops the tour', async ({ page }) => {
    await startTour(page, 360, 740);
    // A spot on the bare map, away from dots, so the tap can't open a place instead. It is just above the
    // tour card, which stays put, and not by the title card, where notices can still appear and cover it.
    const spot = await page.locator('#map canvas').evaluate((canvas) => {
      const dots = Array.from(document.querySelectorAll<HTMLElement>('.fallback-label'), (label) => ({
        x: parseFloat(label.style.left), y: parseFloat(label.style.top),
      }));
      const card = document.querySelector('#campus-tour')!.getBoundingClientRect();
      for (let y = card.top - 24; y > card.top - 160; y -= 8) {
        for (let x = 40; x < innerWidth - 40; x += 8) {
          if (document.elementFromPoint(x, y) !== canvas) continue;
          if (dots.every((dot) => Math.hypot(dot.x - x, dot.y - y) > 48)) return { x, y };
        }
      }
      throw new Error('No bare map to tap');
    });

    await page.touchscreen.tap(spot.x, spot.y);
    await expect(position(page)).toHaveText(stopped);
    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);

    await page.getByRole('button', { name: 'Play campus tour' }).click();
    await expect(position(page)).toHaveText(playing);
    // Playwright taps with one finger. A pinch starts with two, through the DevTools protocol.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: spot.x - 30, y: spot.y }, { x: spot.x + 30, y: spot.y }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(position(page)).toHaveText(stopped);
  });
});

test('rooms from a popup (#365) and a starred building chip (#372) stop the tour', async ({ page }) => {
  const ring = [[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]];
  await page.route('**/buildings.json', (route) => route.fulfill({
    json: [{ name: 'Lab Block', osm: 'way/12', geometry: { type: 'Polygon', coordinates: [ring] } }],
  }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#apj-abdul-kalam-block');
  const popup = page.locator('.maplibregl-popup');
  const rooms = popup.getByRole('button', { name: 'Rooms & floors' });
  await expect(rooms).toBeVisible();

  // The popup stays open while the tour flies off, so its buttons can still be reached from the keyboard.
  await page.getByRole('button', { name: 'Campus tour', exact: true }).click();
  await expect(position(page)).toHaveText(playing);
  await rooms.press('Enter');
  await expect(position(page)).toHaveText(stopped);
  const roomPanel = page.getByRole('dialog', { name: 'A.P.J. Abdul Kalam Block' });
  await expect(roomPanel).toBeVisible();
  // It closes at once, but is only removed a moment later, when it also focuses its button again. Wait for
  // that, or the focus would be taken from the search box typed in next. A role locator skips a closed
  // dialog, so this one looks for the element.
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.room-panel')).toHaveCount(0);
  await expect(rooms).toBeFocused();

  await page.locator('#place-search').fill('Lab Block');
  await page.locator('#building-result-way-12').click();
  await popup.getByRole('button', { name: /^Add Lab Block.* to starred$/ }).click();
  const chip = page.getByRole('list', { name: 'Starred places' }).getByRole('button', { name: /^Lab Block/ });
  await expect(chip).toBeVisible();

  await page.getByRole('button', { name: 'Play campus tour' }).click();
  await expect(position(page)).toHaveText(playing);
  await chip.click();
  await expect(position(page)).toHaveText(stopped);
});

test('a room from My rooms (#379), a named list shown on the map and a room directions link (#378) stop the tour', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('naksha.saved-rooms.v1', JSON.stringify([
      { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: 'A.P.J. Abdul Kalam Block', note: '' },
    ]));
    localStorage.setItem('naksha.named-lists.v1', JSON.stringify([
      { id: 'list-1', name: 'My spots', placeIds: ['main-building', 'sbi'] },
    ]));
  });
  await startTour(page, 1280, 800);
  const play = page.getByRole('button', { name: 'Play campus tour' });
  const listDialog = page.getByRole('dialog', { name: 'List of places' });
  const roomPanel = page.getByRole('dialog', { name: 'A.P.J. Abdul Kalam Block' });

  // Checked before Escape closes anything, as Escape stops the tour too.
  await showToolbarButton(page, 'List of places');
  await page.getByRole('button', { name: 'List of places' }).click();
  await listDialog.locator('.my-rooms').getByRole('button', { name: '004 · A.P.J. Abdul Kalam Block', exact: true }).click();
  await expect(position(page)).toHaveText(stopped);
  await expect(roomPanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.room-panel')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(listDialog).toBeHidden();

  await play.click();
  await expect(position(page)).toHaveText(playing);
  await page.getByRole('button', { name: 'List of places' }).click();
  await listDialog.locator('summary', { hasText: 'My spots' }).click();
  await listDialog.getByRole('button', { name: 'Show on map: My spots' }).click();
  await expect(position(page)).toHaveText(stopped);

  await play.click();
  await expect(position(page)).toHaveText(playing);
  await page.evaluate(() => { location.hash = '#room=apj-abdul-kalam-block/004'; });
  await expect(roomPanel).toBeVisible();
  await expect(position(page)).toHaveText(stopped);
});

test('the tour loads the first time Campus tour is pressed: busy meanwhile, and a failed load says so and can be tried again', async ({ page }) => {
  const tourChunk = /\/assets\/tour-[\w-]+\.js$/;
  let requests = 0;
  let fail = true;
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(tourChunk, async (route) => {
    requests++;
    if (fail) return route.abort();
    await held;
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeAttached();
  const open = page.getByRole('button', { name: 'Campus tour', exact: true });
  const card = page.locator('#campus-tour');
  const status = page.locator('#tour-load-status');
  expect(requests, 'loaded with the map').toBe(0);

  await open.click();
  await expect(status).toHaveText("The campus tour couldn't load. Check your connection and press Campus tour again.");
  await expect(status).toBeVisible();
  await expect(open).not.toHaveAttribute('aria-busy');
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect(card).toBeHidden();

  fail = false;
  await open.click();
  await expect(open).toHaveAttribute('aria-busy', 'true');
  await expect(status).toBeHidden();
  // A second press while it loads doesn't close the tour as soon as it opens.
  await open.click();
  release();
  await expect(card).toBeVisible();
  await expect(position(page)).toHaveText(playing);
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await expect(open).not.toHaveAttribute('aria-busy');
  await expect(page.locator('#tour-title')).toHaveText(tourStops[0]!.title);
});

test('?tour=3 loads the tour with the map and starts it at stop 3, centred in the free map', async ({ page }) => {
  await startTour(page, 1280, 800, 3);
  await expect(page.getByRole('button', { name: 'Campus tour', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Pause campus tour' }).click();
  await expect(position(page)).toHaveText('Paused. Stop 3 of 8');
  await expect.poll(() => stopPlacement(page, placeNames.get(tourStops[2]!.placeId)!)).toMatchObject(centredStop);
});
