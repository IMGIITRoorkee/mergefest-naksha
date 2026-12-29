import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import jsQRModule from 'jsqr';

// jsqr is a CommonJS package, so Node and TypeScript disagree on where its function is.
const jsQR = ((jsQRModule as unknown as { default?: unknown }).default ?? jsQRModule) as typeof jsQRModule;

const code = 'CPM235JP5M';
const live = 'https://imgiitroorkee.github.io/mergefest-naksha/';
const name = 'पंजीकरण / desk #1 🧺';
const hash = `#pin=${code}/${encodeURIComponent(name)}`;

test.use({ viewport: { width: 390, height: 800 } });

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
});

async function save(page: Page, button: string): Promise<Download> {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  return waiting;
}

/** Reads the QR code in a picture, the way a phone would. */
async function read(page: Page, png: Buffer): Promise<string | undefined> {
  const { data, width, height } = await page.evaluate(async (base64) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    const pixels = context.getImageData(0, 0, picture.width, picture.height).data;
    return { data: Array.from(pixels), width: picture.width, height: picture.height };
  }, png.toString('base64'));
  return jsQR(Uint8ClampedArray.from(data), width, height)?.data;
}

for (const view of ['map', 'text view'] as const) {
  test(`a pin's card opens its QR card, and Back returns to the pin in the ${view}`, async ({ page }) => {
    if (view === 'text view') {
      await page.addInitScript(() => {
        const canvas = HTMLCanvasElement.prototype;
        canvas.getContext = new Proxy(canvas.getContext, {
          apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
        });
      });
    }
    await page.goto(`/${hash}`);
    await page.locator('.dropped-pin-card').getByRole('link', { name: 'QR card' }).press('Enter');
    await expect(page).toHaveURL(`/cards.html${hash}`);
    await expect(page.getByRole('img', { name: `QR card for ${name}, DIGIPIN CPM 235J P5M` })).toBeVisible();
    await page.getByRole('link', { name: 'Back to the map' }).click();
    await expect(page.locator('.dropped-pin-card').getByRole('heading', { name })).toBeVisible();
  });
}

test('the card downloads as a PNG that reads back as the live link, and as a PDF with one card or a full page', async ({ page }) => {
  await page.goto(`/cards.html${hash}`);
  // Only this pin's card, and nothing for the other places.
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.getByLabel('Find a card')).toHaveCount(0);
  await expect(page.locator('#all-pdf')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const png = await save(page, 'PNG');
  expect(png.suggestedFilename()).toBe(`naksha-pin-${code}.png`);
  expect(await read(page, await readFile(await png.path()))).toBe(live + hash);

  for (const [button, file, cards] of [
    ['PDF, one card', `naksha-pin-${code}.pdf`, 1],
    ['PDF, full page (12 cards)', `naksha-pin-${code}-page.pdf`, 12],
  ] as const) {
    await expect(page.locator('#download-status')).toHaveText(/is ready\.$/);
    const pdf = await save(page, button);
    expect(pdf.suggestedFilename()).toBe(file);
    const text = (await readFile(await pdf.path())).toString('latin1');
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
    // The page draws the picture once for each card, but holds it only once.
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(1);
    const { drawn } = await page.evaluate(async (body) => {
      const bytes = Uint8Array.from(body, character => character.charCodeAt(0));
      const start = body.indexOf('stream\n') + 7;
      const stream = new Blob([bytes.slice(start, body.indexOf('\nendstream', start))]).stream();
      const content = await new Response(stream.pipeThrough(new DecompressionStream('deflate'))).text();
      return { drawn: content.match(/ Do\b/g)?.length };
    }, text);
    expect(drawn).toBe(cards);
  }
});

test('a pin without a name, a dense code, and another link pasted on the page', async ({ page }) => {
  await page.goto(`/cards.html#pin=${code}`);
  await expect(page.getByRole('img', { name: 'QR card for Dropped pin, DIGIPIN CPM 235J P5M' })).toBeVisible();
  await expect(page.locator('#dense-hint')).toHaveCount(0);
  await page.evaluate(long => { location.hash = long; }, `#pin=${code}/${encodeURIComponent('चाय'.repeat(20))}`);
  await expect(page.locator('#dense-hint')).toContainText('A shorter name is easier to scan.');
  await page.getByRole('link', { name: 'QR cards for every place' }).click();
  await expect(page.getByRole('button', { name: /^All \d+ as PDF/ })).toBeVisible();
});

test('a damaged link or a spot off the map gives a message and no card', async ({ page }) => {
  for (const [link, message] of [
    ['#pin=NOTAPIN/Tea', "This pin link is broken: its DIGIPIN isn't a valid code. There's no card to print."],
    ['#pin=39J49LL8T4/Tea', 'outside this map. There\'s no card to print.'],
  ] as const) {
    await page.goto('about:blank');
    await page.goto(`/cards.html${link}`);
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.locator('canvas')).toHaveCount(0);
    // Only the language button is left.
    await expect(page.getByRole('button')).toHaveText(['हिन्दी']);
  }
  // A damaged name is left out, like on the map.
  await page.goto('about:blank');
  await page.goto(`/cards.html#pin=${code}/%E0%A4`);
  await expect(page.getByRole('img', { name: /^QR card for Dropped pin/ })).toBeVisible();
});

test('the map page never loads the QR code library', async ({ page }) => {
  const files: string[] = [];
  page.on('request', request => files.push(new URL(request.url()).pathname));
  await page.goto(`/${hash}`);
  await expect(page.locator('.dropped-pin-card')).toBeVisible();
  await page.waitForLoadState('networkidle');
  // Without the hash at the end of a built file's name, which can spell "qr" by chance.
  const names = files.map(file => file.replace(/-[\w-]{8}(?=\.\w+$)/, ''));
  expect(names.filter(name => /card|qr/i.test(name))).toEqual([]);
});
