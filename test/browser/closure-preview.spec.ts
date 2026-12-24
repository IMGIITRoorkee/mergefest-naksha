import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

const liveTime = new Date('2026-12-23T12:00:00+05:30');
const closureDay = '2027-01-04';
const nextDay = '2027-01-05';
const sbiName = 'State Bank of India';

const closures = [
  {
    title: 'SBI maintenance',
    place: 'sbi',
    start: `${closureDay}T12:00+05:30`,
    end: `${closureDay}T14:00+05:30`,
    reason: 'Maintenance',
  },
];

let server: ViteDevServer;
let url: string;

test.beforeAll(async () => {
  server = await createServer({
    define: { 'import.meta.env.VITE_MAP_BASE': JSON.stringify('/map/') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  await server.listen();
  url = server.resolvedUrls!.local[0]!;
});

test.afterAll(async () => {
  await server?.close();
});

async function chooseTime(page: Page, value: string): Promise<void> {
  await page.getByRole('button', { name: 'Open at…' }).click();
  await page.getByLabel('Date & time (IST)').fill(value);
  await page.getByRole('button', { name: 'Apply' }).click();
}

for (const view of ['map', 'directory'] as const) {
  test(`syncs temporary closure status and notice with Open at previews in the ${view}`, async ({ page }) => {
    await page.route('**/map/**', (route) => route.fulfill({ body: '' }));
    await page.route(
      (target) => target.pathname === '/data/closures.json' && target.searchParams.has('raw'),
      (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: `export default ${JSON.stringify(JSON.stringify(closures))};`,
        }),
    );

    if (view === 'directory') {
      await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (getContext, element, args) =>
            args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
        });
      });
    }

    await page.clock.setFixedTime(liveTime);
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');

    // 1. Direct link to a place temporarily closed at the selected time
    await page.goto(`${url}?time=${closureDay}T12:30#sbi`);
    await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');

    // 2. Move outside the closure
    await chooseTime(page, `${closureDay}T14:30`);
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);

    // 3. Move back into the closure
    await chooseTime(page, `${closureDay}T12:30`);
    await expect(details.locator('.place-hours')).toHaveText('Closed at selected time');
    await expect(details.locator('.place-closed')).toContainText('Closed until 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');

    // 4. Reset to now restores live-time status and removes future closure notice
    await page.getByRole('button', { name: 'Reset to now' }).click();
    await expect(details.locator('.place-hours')).toContainText('Open · closes at 4 pm');
    await expect(details.locator('.place-closed')).toHaveCount(0);

    // 5. Standalone ?date= link keeps full-day closure wording
    await page.goto(`${url}?date=${closureDay}#sbi`);
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-closed')).toContainText('Closed 12:00 pm – 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');

    // 6. Combined ?date= and ?time=: ?date= wins for the closure note
    await page.goto(`${url}?date=${closureDay}&time=${nextDay}T12:30#sbi`);
    await expect(details.getByRole('heading', { name: sbiName })).toBeVisible();
    await expect(details.locator('.place-closed')).toContainText('Closed 12:00 pm – 2:00 pm');
    await expect(details.locator('.place-closed')).toContainText('Maintenance');
  });
}
