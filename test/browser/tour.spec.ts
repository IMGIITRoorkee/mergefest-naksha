import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { ScreenRect } from '../../src/popup-placement.ts';
import { freeArea } from '../../src/tour-camera.ts';

const tourStops = JSON.parse(readFileSync(new URL('../../data/tour.json', import.meta.url), 'utf8')) as { placeId: string; title: string }[];
const placeNames = new Map((JSON.parse(readFileSync(new URL('../../data/places.geojson', import.meta.url), 'utf8')) as {
  features: { properties: { id: string; name: string } }[];
}).features.map(({ properties }) => [properties.id, properties.name]));
const sizes = [[1280, 800], [740, 360], [360, 740]] as const;

async function startTour(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?tour=1');
  await expect(page.locator('#tour-title')).toHaveText('Main Gate');
  await expect(page.locator('#campus-tour')).toBeVisible();
}

test('tour sits at the bottom on phone sizes and keeps Main Gate above the card', async ({ page }) => {
  for (const [width, height] of [[360, 740], [740, 360], [1280, 800]] as const) {
    await startTour(page, width, height);
    const card = await page.locator('#campus-tour').boundingBox();
    expect(card).not.toBeNull();
    expect(card!.y + card!.height).toBeLessThanOrEqual(height);
    if (width <= 500) expect(card!.y).toBeGreaterThan(height / 2);
    // The map's credit stays in view, above or beside the card.
    const credit = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
    const overlaps = credit.x < card!.x + card!.width && credit.x + credit.width > card!.x
      && credit.y < card!.y + card!.height && credit.y + credit.height > card!.y;
    expect(overlaps, `credit ${JSON.stringify(credit)} under the card ${JSON.stringify(card)}`).toBe(false);
    await page.screenshot({ path: `test-results/tour-${width}x${height}.png` });
  }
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

test('stopping the tour by Escape or wheel updates the live stop text', async ({ page }) => {
  await startTour(page, 360, 740);
  await page.keyboard.press('Escape');
  await expect(page.locator('#tour-position')).toHaveText('Stopped. Stop 1 of 8');
  await page.getByRole('button', { name: 'Play campus tour' }).click();
  await page.locator('#map canvas').dispatchEvent('wheel', { deltaY: 100 });
  await expect(page.locator('#tour-position')).toHaveText('Stopped. Stop 1 of 8');
});

test('the place list stops the tour', async ({ page }) => {
  await startTour(page, 1280, 800);
  await page.getByRole('button', { name: 'List of places' }).click();
  await page.getByRole('dialog', { name: 'List of places' }).getByRole('button', { name: 'Main Gate', exact: true }).click();
  await expect(page.locator('#tour-position')).toHaveText('Stopped. Stop 1 of 8');
});

test('drag stops the tour', async ({ page }) => {
  await startTour(page, 1280, 800);
  await page.locator('#map canvas').dispatchEvent('mousedown', { button: 0, clientX: 600, clientY: 500 });
  await page.locator('#map canvas').dispatchEvent('mousemove', { buttons: 1, clientX: 640, clientY: 520 });
  await page.locator('#map canvas').dispatchEvent('mouseup', { button: 0, clientX: 640, clientY: 520 });
  await expect(page.locator('#tour-position')).toHaveText('Stopped. Stop 1 of 8');
});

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

test.describe('the tour camera', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const [width, height] of sizes) {
    test(`centres every stop in the map that the cards leave free at ${width}×${height}`, async ({ page }) => {
      await startTour(page, width, height);
      await page.getByRole('button', { name: 'Pause campus tour' }).click();
      for (const stop of tourStops) {
        await expect(page.locator('#tour-title')).toHaveText(stop.title);
        const name = placeNames.get(stop.placeId)!;
        await expect.poll(() => stopPlacement(page, name), { message: stop.title })
          .toMatchObject({ inFreeArea: true, centred: true, underCards: [] });
        if (stop.placeId === 'main-building' || stop.placeId === 'lecture-hall-complex') {
          await page.screenshot({ path: `test-results/tour-${stop.placeId}-${width}x${height}.png` });
        }
        await page.getByRole('button', { name: 'Next tour stop' }).click();
      }
    });
  }

  test('leaves nothing on the map: after the tour, Post Office opens where it does without one', async ({ page }) => {
    async function openPostOffice(): Promise<{ x: number; y: number }> {
      const more = page.getByRole('button', { name: 'More' });
      if (await more.isVisible()) await more.click();
      await page.getByRole('button', { name: 'List of places' }).click();
      await page.getByRole('dialog', { name: 'List of places' }).getByRole('button', { name: 'Post Office', exact: true }).click();
      await expect(page.locator('.maplibregl-popup')).toBeVisible();
      // Once the popup has moved the map clear of the cards, the dot stays put.
      let last = '';
      await expect.poll(async () => {
        const now = JSON.stringify(await dotOf(page, 'Post Office'));
        const settled = now === last;
        last = now;
        return settled;
      }, { intervals: [250] }).toBe(true);
      const { x, y } = JSON.parse(last) as { x: number; y: number };
      return { x: Math.round(x), y: Math.round(y) };
    }
    for (const [width, height] of [[1280, 800], [360, 740]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      const withoutTour = await openPostOffice();
      await page.goto('/?tour=2');
      await expect(page.locator('#tour-title')).toHaveText(tourStops[1]!.title);
      await page.getByRole('button', { name: 'Stop campus tour' }).click();
      await expect(page.locator('#campus-tour')).toBeHidden();
      expect(await openPostOffice(), `${width}×${height}`).toEqual(withoutTour);
    }
  });
});

test('Stop pressed with the keyboard gives the focus back to the Campus tour button', async ({ page }) => {
  await startTour(page, 1280, 800);
  await page.locator('#tour-stop').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#campus-tour')).toBeHidden();
  await expect(page.locator('#tour-open')).toBeFocused();

  // On a phone the button is in the More menu, which closes while the tour runs and opens again for the focus.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Campus tour' }).press('Enter');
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
    const position = page.locator('#tour-position');
    // A spot on the bare map, away from dots, so the tap can't open a place instead.
    const spot = await page.locator('#map canvas').evaluate((canvas) => {
      const dots = Array.from(document.querySelectorAll<HTMLElement>('.fallback-label'), (label) => ({
        x: parseFloat(label.style.left), y: parseFloat(label.style.top),
      }));
      for (let y = 200; y < 440; y += 20) {
        for (let x = 40; x < 320; x += 20) {
          if (document.elementFromPoint(x, y) !== canvas) continue;
          if (dots.every((dot) => Math.hypot(dot.x - x, dot.y - y) > 60)) return { x, y };
        }
      }
      throw new Error('No bare map to tap');
    });

    await page.touchscreen.tap(spot.x, spot.y);
    await expect(position).toHaveText('Stopped. Stop 1 of 8');
    await expect(page.locator('.maplibregl-popup')).toHaveCount(0);

    await page.getByRole('button', { name: 'Play campus tour' }).click();
    await expect(position).toHaveText('Stop 1 of 8');
    // Playwright taps with one finger. A pinch starts with two, through the DevTools protocol.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: spot.x - 30, y: spot.y }, { x: spot.x + 30, y: spot.y }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(position).toHaveText('Stopped. Stop 1 of 8');
  });
});
