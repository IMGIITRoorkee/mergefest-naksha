import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';

const sundayNight = '2026-12-27T21:00:00+05:30';
const gate = {
  title: 'Main Gate closed',
  place: 'main-gate',
  start: '2026-12-28T06:00+05:30',
  end: '2026-12-28T18:00+05:30',
  reason: 'Made-up road repair',
  url: 'https://example.com/notice',
};
const bank = {
  title: 'Bank closed',
  place: 'sbi',
  start: '2026-12-28T00:00+05:30',
  end: '2026-12-29T00:00+05:30',
  reason: 'Made-up stocktaking',
};
const road = {
  title: 'Thomson Marg west',
  line: [[77.8934776, 29.8659968], [77.8943896, 29.8659352]],
  start: '2026-12-30T09:00+05:30',
  end: '2027-01-01T18:00+05:30',
  reason: 'Made-up barriers',
};
const tooFar = { ...gate, title: 'Too far ahead', start: '2027-01-04T06:00+05:30', end: '2027-01-04T18:00+05:30' };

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

async function setup(page: Page, view: 'map' | 'directory', closures: unknown[]): Promise<void> {
  await page.route('**/map/**', (route) => route.fulfill({ body: '' }));
  await page.route(
    (target) => target.pathname === '/data/closures.json' && target.searchParams.has('raw'),
    (route) => route.fulfill({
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
}

const rows = (page: Page) => page.locator('#closed-list li button');

for (const view of ['map', 'directory'] as const) {
  test(`lists closures that are coming up and opens them in the ${view}`, async ({ page }) => {
    await setup(page, view, [tooFar, road, gate, bank]);
    await page.clock.setFixedTime(new Date(sundayNight));
    await page.goto(url);
    const button = page.locator('#closed-button');
    const list = page.locator('#closed-list');
    const details = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-place-details');

    await expect(button).toHaveText('Planned closures (3)');
    await button.click();
    await expect(list.getByRole('heading', { name: 'Closed today' })).toBeVisible();
    await expect(list).toContainText('Nothing is closed today.');
    await expect(list.getByRole('list', { name: 'Coming up' }).getByRole('button')).toHaveText([
      /Bank closed.*Closed Mon, 28 Dec, 12:00 am – Tue, 29 Dec, 12:00 am/,
      /Main Gate closed.*Closed Mon, 28 Dec, 6:00 am – 6:00 pm/,
      /Thomson Marg west.*Closed Wed, 30 Dec, 9:00 am – Fri, 1 Jan, 6:00 pm/,
    ]);

    await list.getByRole('button', { name: /Main Gate closed/ }).press('Enter');
    const note = details.locator('.place-closed');
    await expect(note).toHaveText('Closed Mon, 28 Dec, 6:00 am – 6:00 pm · Made-up road repair · Notice');
    await expect(note.getByRole('link', { name: 'Notice' })).toHaveAttribute('href', gate.url);

    await page.goto(`${url}#sbi`);
    await expect(details.locator('.place-hours')).toHaveText('Closed · opens Tuesday at 10 am');
    await expect(details.locator('.place-closed')).toContainText('Made-up stocktaking');

    await button.click();
    await list.getByRole('button', { name: /Thomson Marg/ }).click();
    const card = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-pin');
    await expect(card).toContainText('Made-up barriers');
  });
}

test('the list of closures changes language while it is open', async ({ page }) => {
  await setup(page, 'directory', [gate]);
  await page.clock.setFixedTime(new Date(sundayNight));
  await page.goto(url);
  const list = page.locator('#closed-list');
  await page.locator('#closed-button').click();
  await expect(list).toContainText('Nothing is closed today.');

  await page.locator('#lang-toggle').evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('#closed-button')).toHaveText('आगे की बंदी (1)');
  await expect(list).toContainText('आज कुछ बंद नहीं है।');
  await expect(list.getByRole('list', { name: 'आने वाले दिनों में' })).toContainText(/बंद: .*28 दिसंबर/);
});

test('counts what is coming up from Open at… and ?date=', async ({ page }) => {
  await setup(page, 'directory', [tooFar, gate]);
  await page.clock.setFixedTime(new Date(sundayNight));
  const button = page.locator('#closed-button');

  await page.goto(`${url}?time=2026-12-28T12:00`);
  await expect(button).toHaveText('Closed (1)');
  await button.click();
  await expect(rows(page)).toHaveText([/Closed until 6:00 pm/, /Too far ahead.*Mon, 4 Jan/]);

  await page.goto(`${url}?date=2026-12-29`);
  await expect(button).toHaveText('Planned closures (1)');
  await button.click();
  await expect(page.locator('#closed-list')).toContainText('Nothing is closed on this date.');
  await expect(rows(page)).toHaveText([/Too far ahead/]);

  await page.goto(`${url}?date=2027-01-05`);
  await expect(button).toBeHidden();
});

test('moves a closure to today without a reload, and keeps the focus on it', async ({ page }) => {
  await setup(page, 'directory', [gate]);
  await page.clock.install({ time: new Date('2026-12-27T23:59:00+05:30') });
  await page.goto(url);
  const list = page.locator('#closed-list');
  await page.locator('#closed-button').click();
  await rows(page).focus();

  await page.clock.fastForward('02:00');
  await expect(page.locator('#closed-button')).toHaveText('Closed (1)');
  await expect(list.getByRole('heading', { name: 'Coming up' })).toBeHidden();
  await expect(list.getByText('Nothing is closed')).toBeHidden();
  await expect(rows(page)).toContainText('Closed from 6:00 am');
  await expect(rows(page)).toBeFocused();
});

test('does not draw a planned road closure until it is chosen', async ({ page }) => {
  await setup(page, 'directory', [road]);
  await page.route('**/campus.svg', (route) => route.fulfill({
    body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}"><path class="campus-boundary" d="M0 0 1 1Z"/><path class="campus-roads" d="M0 0 1 1"/><path class="campus-paths" d="M0 0 1 1"/><g class="campus-buildings"><path d="M0 0 1 1Z"/></g></svg>`,
  }));
  await page.clock.setFixedTime(new Date(sundayNight));
  await page.goto(url);
  await expect(page.locator('.campus-overview > svg')).toBeVisible();
  await expect(page.locator('.closed-roads path')).toHaveCount(0);

  await page.locator('#closed-button').click();
  await rows(page).click();
  await expect(page.locator('.closed-roads g.selected')).toHaveCount(1);
  await page.locator('#no-webgl-pin').getByRole('button', { name: /close/i }).first().click();
  await expect(page.locator('.closed-roads path')).toHaveCount(0);
});

test('fits a phone, upright or on its side', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, 'directory', [gate, bank, road]);
  await page.clock.setFixedTime(new Date(sundayNight));
  await page.goto(url);
  // Fonts are wider on some phones than on others.
  await page.addStyleTag({ content: '* { letter-spacing: 1px !important; }' });
  await page.locator('#more-button').click();
  await page.locator('#closed-button').click();
  const list = page.locator('#closed-list');
  for (const size of [{ width: 360, height: 740 }, { width: 740, height: 360 }]) {
    await page.setViewportSize(size);
    await expect(list).toBeInViewport({ ratio: 1 });
    expect(await list.locator('.place-list-body').evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
  }
});
