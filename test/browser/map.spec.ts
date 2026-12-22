import { readFileSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { CATEGORIES } from '../../src/categories.ts';
import type { PlaceCollection } from '../../src/places.ts';

const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
const expected = places.features.map(({ properties: { name, category } }) => ({
  name, color: parseInt(CATEGORIES[category].color.slice(1), 16),
}));

const test = base.extend<{ startOnMap: boolean }>({
  startOnMap: [true, { option: true }],
  page: async ({ page, context, baseURL, startOnMap }, use) => {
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
    if (startOnMap) {
      await page.goto('/');
      await expect(page.locator('.fallback-label')).toHaveCount(expected.length);
    }
    await use(page);
    expect(errors, 'Console errors, uncaught exceptions or off-site requests').toEqual([]);
  },
});

// SBI is closed on the pinned Sunday and opens at 10:00 IST on Monday.
const liveTime = new Date('2026-12-20T05:30:00Z');
const chosenLink = '/?time=2026-12-21T11:00#sbi';

test.describe('opening hours without WebGL2', () => {
  test.use({ startOnMap: false });

  test('a chosen-time link filters the directory and reset restores live hours', async ({ page }) => {
    await page.addInitScript(() => {
      const canvas = HTMLCanvasElement.prototype;
      canvas.getContext = new Proxy(canvas.getContext, {
        apply: (getContext, element, args) =>
          args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
      });
    });
    await page.clock.setFixedTime(liveTime);
    await page.goto(chosenLink);
    const directory = page.locator('#no-webgl');
    const bankRow = directory.locator('#places-list').getByRole('button', {
      name: 'State Bank of India', exact: true, includeHidden: true,
    });
    const details = directory.locator('#no-webgl-place-details');
    const hours = details.locator('.place-hours');
    const firstDay = details.locator('tr[aria-current="date"] th');
    const categories = directory.locator('#text-category-filters');
    await expect(page.locator('#open-at-banner')).toContainText('Previewing');
    await expect(bankRow).toBeVisible();
    await expect(directory.getByRole('button', { name: 'Rajendra Bhawan', exact: true })).toHaveCount(0);
    await expect(hours).toHaveAttribute('data-state', 'open');
    await details.getByText('Weekly hours', { exact: true }).click();
    await expect(firstDay).toHaveText(/Mon/);

    await categories.getByRole('checkbox', { name: 'Services' }).uncheck();
    await expect(bankRow).toBeHidden();
    await expect(details).toContainText('The Services category is hidden by your filters.');
    await expect(hours).toHaveAttribute('data-state', 'open');
    await categories.getByRole('checkbox', { name: 'Services' }).check();

    const openAt = page.getByRole('button', { name: 'Open at…' });
    await openAt.focus();
    await page.keyboard.press('Enter');
    const input = page.getByLabel('Date & time (IST)');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('2026-12-21T11:00');
    await input.fill('2026-12-21T17:30');
    await page.getByRole('button', { name: 'Apply', exact: true }).press('Enter');
    await expect(bankRow).toBeHidden();
    await expect(details).toContainText('This place has no matching opening hours for the selected time.');
    await expect(hours).toHaveAttribute('data-state', 'closed');

    await page.getByRole('button', { name: 'Reset to now' }).click();
    await expect(page).toHaveURL(/\/#sbi$/);
    await expect(page.locator('#open-at-banner')).toBeHidden();
    await expect(bankRow).toBeVisible();
    await expect(hours).toHaveAttribute('data-state', 'closed');
    await expect(firstDay).toHaveText(/Sun/);
    await expect(details.getByText('This place has no matching opening hours for the selected time.')).toBeHidden();

    await page.goto('/?time=2026-12-21T17:30#sbi');
    await expect(bankRow).toBeHidden();
    await expect(details.getByRole('heading', { name: 'State Bank of India' })).toBeVisible();
    await expect(details).toContainText('This place has no matching opening hours for the selected time.');
  });
});

test('the map recovers the time last applied in the text directory', async ({ page }) => {
  await page.clock.setFixedTime(liveTime);
  await page.goto(chosenLink);
  const bankLabel = page.locator('.fallback-label').filter({ hasText: 'State Bank of India' });
  await expect(bankLabel).toBeVisible();
  const canvas = page.locator('.maplibregl-canvas');
  const context = await canvas.evaluateHandle((element: HTMLCanvasElement) =>
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context'));
  await context.evaluate(extension => extension!.loseContext());

  const directory = page.locator('#no-webgl');
  await expect(directory).toBeVisible();
  await expect(directory.locator('.place-hours')).toHaveAttribute('data-state', 'open');
  await page.getByRole('button', { name: 'Open at…' }).click();
  await page.getByLabel('Date & time (IST)').fill('2026-12-21T17:30');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(directory.locator('.place-hours')).toHaveAttribute('data-state', 'closed');

  await context.evaluate(extension => extension!.restoreContext());
  await expect(directory).toBeHidden();
  await expect(bankLabel).toBeHidden();
  await expect(page.locator('.maplibregl-popup .place-hours')).toHaveAttribute('data-state', 'closed');
  await expect(page).toHaveURL(/time=2026-12-21T17%3A30#sbi$/);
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

test.describe('room directions on a phone', () => {
  test.use({ startOnMap: false, viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  for (const textOnly of [false, true]) {
    test(`loads only the requested room data in ${textOnly ? 'text' : 'map'} view`, async ({ page }) => {
      if (textOnly) await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (get, el, args) => args[0] === 'webgl2' ? null : Reflect.apply(get, el, args),
        });
      });
      const requests: string[] = [];
      await page.route('**/indoor/**', route => {
        const path = new URL(route.request().url()).pathname;
        requests.push(path);
        if (path === '/indoor/rooms.json') return route.fulfill({ json: [
          { building: 'sample-hall', name: 'Sample Hall', id: 'b', label: '101', aliases: ['Demo 101'], floorLabel: 'First floor' },
        ] });
        return route.fulfill({ path: 'test/fixtures/sample-hall.json' });
      });
      await page.goto('/');
      const input = page.locator('#place-search');
      await input.fill('LHC');
      await expect(page.locator('#place-search-results')).toContainText('New Lecture Hall Complex');
      expect(requests).toEqual([]);
      await input.fill('Demo 101');
      const room = page.getByRole('option', { name: /Sample Hall/ });
      await expect(room).toBeVisible();
      expect(requests).toEqual(['/indoor/rooms.json']);
      await room.tap();
      const panel = page.getByRole('dialog', { name: 'Sample Hall' });
      await expect(panel).toContainText('101 · First floor');
      await expect(panel).toContainText('West gate');
      await expect(panel.locator('svg .selected')).toHaveText('101');
      await panel.getByRole('button', { name: 'Ground floor' }).tap();
      await expect(panel.getByRole('button', { name: 'G01' })).toBeVisible();
      await panel.getByRole('button', { name: 'First floor' }).press('Enter');
      await expect(panel.locator('svg .selected')).toHaveText('101');
      await page.keyboard.press('Escape');
      await expect(input).toBeFocused();
      expect(requests).toEqual(['/indoor/rooms.json', '/indoor/sample-hall.json']);
    });
  }
});
