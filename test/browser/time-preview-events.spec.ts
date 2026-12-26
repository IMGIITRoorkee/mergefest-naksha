import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

const liveClock = new Date('2026-12-25T10:00:00+05:30'); // Christmas Day in data/holidays.json
const republicDay = '2027-01-26';
const nextDay = '2027-01-27';
const library = 'central-library';

const events = [
  {
    id: 'holiday-talk',
    title: 'Made-up Republic Day talk',
    place: library,
    start: `${republicDay}T09:30+05:30`,
    end: `${republicDay}T11:00+05:30`,
  },
  {
    id: 'late-night',
    title: 'Made-up midnight watch',
    place: library,
    start: `${republicDay}T22:00+05:30`,
    end: `${nextDay}T02:00+05:30`,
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

async function setup(page: Page, view: 'map' | 'directory'): Promise<void> {
  await page.route('**/map/**', (route) => route.fulfill({ body: '' }));
  await page.route(
    (target) => target.pathname === '/data/events.json' && target.searchParams.has('raw'),
    (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `export default ${JSON.stringify(JSON.stringify(events))};`,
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
  await page.clock.setFixedTime(liveClock);
}

for (const view of ['map', 'directory'] as const) {
  test(`syncs holiday notice, events list, and place popup with ?time= previews in the ${view}`, async ({ page }) => {
    await setup(page, view);
    const holidayBanner = page.locator(view === 'map' ? '#holiday-notice' : '#no-webgl-holiday-notice');
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');
    const list = page.locator('#today-list');

    // 1. Open Republic Day preview while live clock is Christmas Day.
    await page.goto(`${url}?time=${republicDay}T10:00#${library}`);
    await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();
    await expect(holidayBanner).toBeVisible();
    await expect(holidayBanner).toContainText('Republic Day');
    await expect(holidayBanner).not.toContainText('Christmas Day');

    await expect(details.locator('.place-events')).toContainText('Tue, 26 Jan');
    await expect(details.locator('.place-events')).toContainText('Made-up Republic Day talk');
    await expect(details.locator('.place-events .place-event-now')).toHaveText('On now');

    await page.getByRole('button', { name: 'Browse events' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on Tue, 26 Jan");
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue(republicDay);
    await expect(list.getByRole('button', { name: /Made-up Republic Day talk.*On now/ })).toBeVisible();
    await list.getByRole('button', { name: 'Close', exact: true }).click();

    // 2. Past-midnight event stays visible and On now at 01:00 on Jan 27, when holiday banner clears.
    await page.goto(`${url}?time=${nextDay}T01:00#${library}`);
    await expect(holidayBanner).toBeHidden();
    await expect(details.locator('.place-events')).toContainText('Wed, 27 Jan');
    await expect(details.locator('.place-events')).toContainText('Made-up midnight watch');
    await expect(details.locator('.place-events .place-event-now')).toHaveText('On now');

    // 3. Combined ?date= and ?time=: ?time= wins over ?date=.
    await page.goto(`${url}?date=2026-12-25&time=${republicDay}T10:00#${library}`);
    await expect(holidayBanner).toContainText('Republic Day');
    await page.getByRole('button', { name: 'Browse events' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on Tue, 26 Jan");
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue(republicDay);
    await list.getByRole('button', { name: 'Close', exact: true }).click();

    // 4. Choosing a date in What's on clears ?time=, and Back restores ?time=.
    await page.getByRole('button', { name: 'Browse events' }).click();
    await page.getByLabel('Date in Roorkee').fill('2026-12-25');
    await page.getByRole('button', { name: 'Show events' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on Fri, 25 Dec");
    expect(new URL(page.url()).searchParams.has('time')).toBe(false);
    await expect(holidayBanner).toContainText('Christmas Day');

    await page.goBack();
    await expect(list.getByRole('heading')).toHaveText("What's on Tue, 26 Jan");
    expect(new URL(page.url()).searchParams.get('time')).toBe(`${republicDay}T10:00`);
    await expect(holidayBanner).toContainText('Republic Day');
    await list.getByRole('button', { name: 'Close', exact: true }).click();

    // 5. Reset to now removes ?time= and falls back to the remaining ?date=2026-12-25.
    await page.getByRole('button', { name: 'Reset to now' }).click();
    await expect(holidayBanner).toContainText('Christmas Day');
    await expect(details.locator('.place-events')).toHaveCount(0);
    await page.getByRole('button', { name: 'Browse events' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on Fri, 25 Dec");
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue('2026-12-25');
    await expect(list.getByText('No events on this date.')).toBeVisible();
    await list.getByRole('button', { name: 'Close', exact: true }).click();

    // 6. Reset to now on a standalone ?time= link restores live-clock heading and holiday notice.
    await page.goto(`${url}?time=${republicDay}T10:00#${library}`);
    await expect(holidayBanner).toContainText('Republic Day');
    await page.getByRole('button', { name: 'Reset to now' }).click();
    await expect(holidayBanner).toContainText('Christmas Day');
    await expect(details.locator('.place-events')).toHaveCount(0);
    await page.getByRole('button', { name: 'Browse events' }).click();
    await expect(list.getByRole('heading')).toHaveText("What's on today");
    await expect(page.getByLabel('Date in Roorkee')).toHaveValue('2026-12-25');
    await expect(list.getByText('No upcoming events today.')).toBeVisible();
  });
}
