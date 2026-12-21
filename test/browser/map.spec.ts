import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { CATEGORIES } from '../../src/categories.ts';
import type { PlaceCollection } from '../../src/places.ts';

const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
const expected = places.features.map(({ properties: { name, category } }) => ({
  name, color: parseInt(CATEGORIES[category].color.slice(1), 16),
}));

const test = base.extend({
  page: async ({ page, context, baseURL }, use) => {
    const errors: string[] = [];
    context.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    context.on('weberror', error => errors.push(error.error().message));
    context.on('request', request => {
      if (new URL(request.url()).origin !== baseURL) errors.push(request.url());
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL) return route.abort();
      // Empty tile probes keep Naksha on the built-in, background-only FALLBACK_STYLE.
      if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      errors.push(socket.url());
      return socket.close();
    });
    await page.goto('/');
    await expect(page.locator('.fallback-label')).toHaveCount(expected.length);
    await use(page);
    expect(errors, 'Console errors, uncaught exceptions or off-site requests').toEqual([]);
  },
});

// The fallback labels sit 10 CSS pixels below the dots. Hide overlays only for
// the colour sample, since a wider toolbar can cover a dot on some systems.
async function drawnDots(page: Page, places: typeof expected) {
  const png = (await page.screenshot({
    style: '.fallback-label, .map-tools, .legend-card, .maplibregl-control-container { visibility: hidden; }',
  })).toString('base64');
  return page.locator('.fallback-label').evaluateAll(async (labels, { png, places }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const dots = [];
    for (const label of labels) {
      const place = places.find(p => p.name === label.textContent);
      if (!place) continue;
      const box = label.getBoundingClientRect();
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y - 10);
      const pixels = ctx.getImageData(x - 5, y - 5, 11, 11).data;
      for (let i = 0; i < pixels.length; i += 4) {
        const rgb = (pixels[i]! << 16) | (pixels[i + 1]! << 8) | pixels[i + 2]!;
        if (rgb === place.color) {
          dots.push({ name: place.name, x, y });
          break;
        }
      }
    }
    return dots;
  }, { png, places });
}

async function waitForDots(page: Page, places: typeof expected) {
  let dots: Awaited<ReturnType<typeof drawnDots>> = [];
  await expect.poll(async () => {
    dots = await drawnDots(page, places);
    return dots.map(dot => dot.name).sort();
  }).toEqual(places.map(place => place.name).sort());
  return dots;
}

// A fixed dismissal point can become a place when new dots are added.
async function emptyMapPoint(canvas: Locator) {
  return canvas.evaluate(element => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const labels = Array.from(document.querySelectorAll('.fallback-label'), label => label.getBoundingClientRect());
    // Leave room around each label for its dot (10px above it) and the tap.
    const gap = 32;
    for (let y = height - gap; y >= gap; y -= gap) {
      for (let x = gap; x <= width - gap; x += gap) {
        const px = left + x;
        const py = top + y;
        if (document.elementFromPoint(px, py) !== element) continue;
        const nearPlace = labels.some(box =>
          px >= box.left - gap && px <= box.right + gap && py >= box.top - gap && py <= box.bottom + gap
        );
        if (!nearPlace) return { x, y };
      }
    }
    throw new Error('No empty canvas space to dismiss the popup');
  });
}

test.describe('campus overview', () => {
  test.use({ viewport: { width: 1920, height: 1200 } });
  test('draws every place in its category colour', async ({ page }) => {
    expect(expected.length).toBeGreaterThan(0);
    await waitForDots(page, expected);
  });
});

for (const width of [1280, 360]) {
  test.describe(`at ${width}px`, () => {
    const phone = width === 360;
    test.use({ viewport: { width, height: 740 }, hasTouch: phone, isMobile: phone });
    test('opens the right popup from a dot and closes it on the map', async ({ page }) => {
      const target = expected.find(place => place.name === 'Swimming Pool')!;
      const canvas = page.locator('.maplibregl-canvas');
      const press = phone ? 'tap' : 'click';
      const [dot] = await waitForDots(page, [target]);
      await canvas[press]({ position: dot! });
      const popup = page.locator('.maplibregl-popup');
      await expect(popup.getByRole('heading')).toHaveText(target.name);
      await expect(popup).toBeInViewport({ ratio: 1 });
      await canvas[press]({ position: await emptyMapPoint(canvas) });
      await expect(popup).toHaveCount(0);
    });
  });
}

test('Back and Forward restore the preview clock, including live entries', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:00:00+05:30'));
  await page.goto('/?time=2026-12-21T10:00#sbi');
  const banner = page.locator('#open-at-banner');
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Open · closes');
  await page.locator('#place-list-button').click();
  await page.locator('#place-list [data-place-id="central-library"]').click();
  await expect(page).toHaveURL(/#central-library$/);
  await page.locator('#open-at-button').click();
  await page.locator('#open-at-input').fill('2026-12-21T23:00');
  await page.locator('#open-at-apply').click();
  await expect(banner).toContainText('23:00');
  await page.goBack();
  await expect(banner).toContainText('10:00');
  await expect(popup).toContainText('Open · closes');
  await page.goForward();
  await expect(banner).toContainText('23:00');
  await expect(popup).toContainText('Central Library');
  await page.locator('#open-at-reset').click();
  await page.goBack();
  await expect(banner).toContainText('10:00');
  await page.goForward();
  await expect(banner).toBeHidden();
});
