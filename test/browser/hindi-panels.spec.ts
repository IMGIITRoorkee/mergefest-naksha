import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { cutOff, switchLanguage, toggle, withoutMap, wordsOn, wrongLanguage } from './hindi-page.ts';

const places = (JSON.parse(readFileSync(new URL('../../data/places.geojson', import.meta.url), 'utf8')) as {
  features: { properties: { name: string; name_hi?: string } }[];
}).features;
const PIN = 'CPM235JP5M';
const BLOCK = 'A.P.J. Abdul Kalam Block';

/** Names that people wrote, places with only an English name, and what's the same in both languages. A room's directions are only in English. */
const SAME = new Set(['Naksha', 'DIGIPIN', 'OpenStreetMap', '© OpenStreetMap', 'Esri', 'Trip', 'Maths, 9 am', 'Tea stall', 'APJ gate', `004 · ${BLOCK}`, 'CPM 235J P5M', '2D', '3D', 'Enter', 'Escape', 'Ctrl + K',
  ...places.filter(({ properties }) => !properties.name_hi).map(({ properties }) => properties.name)]);

test.use({ viewport: { width: 390, height: 800 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
  await page.addInitScript(([block]) => {
    localStorage.setItem('naksha.named-lists.v1', JSON.stringify([{ id: 'trip', name: 'Trip', placeIds: ['central-library', 'sbi'] }]));
    localStorage.setItem('naksha.saved-rooms.v1', JSON.stringify([
      { building: 'apj-abdul-kalam-block', id: '004', label: '004', name: block, note: 'Maths, 9 am' },
    ]));
  }, [BLOCK]);
});

const press = (page: Page, selector: string) => page.locator(selector).evaluate((button: HTMLElement) => button.click());
const inPanel = (page: Page, name: string) => page.locator('dialog[open]').getByRole('button', { name }).first();

interface Panel {
  name: string;
  hash?: string;
  /** The part of the page that has the panel. */
  at: string;
  open?: (page: Page) => Promise<void>;
  only?: 'map' | 'text view';
}

const PANELS: Panel[] = [
  { name: 'the list of places', at: '#place-list', open: (page) => press(page, '#place-list-button') },
  { name: 'the list picker', hash: '#central-library', at: '#list-picker', open: async (page) => {
    await page.getByRole('button', { name: 'Add to list' }).click();
    await inPanel(page, 'New list').click();
  } },
  { name: 'a shared list', hash: '#list=Trip/central-library,sbi,gone', at: '#search-note, #no-webgl-pin' },
  { name: 'a broken list link', hash: '#list=Trip', at: '#place-notice' },
  { name: 'a pin', hash: `#pin=${PIN}/Tea%20stall`, at: '.dropped-pin-card' },
  { name: 'a pin without a name', hash: `#pin=${PIN}`, at: '.dropped-pin-card' },
  { name: 'a broken pin link', hash: '#pin=NOTAPIN', at: '#place-notice' },
  { name: 'a room', hash: '#room=apj-abdul-kalam-block/004', at: '.room-panel' },
  { name: 'a room link that is gone', hash: '#room=unknown/1', at: '#place-notice' },
  { name: 'the event list', at: '#today-list', open: (page) => press(page, '#today-button') },
  { name: 'printing', at: '#print-picker', open: (page) => press(page, '#print-button') },
  { name: 'the keyboard shortcuts', at: '#keyboard-help', open: (page) => page.keyboard.press('?') },
  { name: 'about', at: '#about-panel', open: (page) => press(page, '#about-button') },
  { name: 'the tour', at: '#campus-tour', only: 'map', open: async (page) => {
    await press(page, '#tour-open');
    await page.locator('#campus-tour').getByRole('button', { name: 'Pause' }).click();
  } },
];

for (const view of ['map', 'text view'] as const) {
  for (const { name, hash = '', at, open, only } of PANELS) {
    if (only && only !== view) continue;
    test(`${name} changes language while it is open in the ${view}`, async ({ page }) => {
      if (view === 'text view') await withoutMap(page);
      await page.goto(`/${hash}`);
      await expect(page.locator(view === 'map' ? '.maplibregl-canvas' : '#no-webgl')).toBeVisible();
      await open?.(page);
      const panel = page.locator(at).filter({ visible: true }).first();
      await expect(panel).toBeVisible();
      await expect.poll(() => wordsOn(page, at)).not.toContain('Loading…');
      const english = await wordsOn(page, at);
      expect(english.length).toBeGreaterThan(0);
      expect(await cutOff(page, at)).toEqual([]);
      // A mark that a panel drawn again wouldn't have, and words someone is still typing.
      await panel.evaluate((element) => element.setAttribute('data-same', ''));
      const field = panel.locator('input[type="text"]').filter({ visible: true }).first();
      const typing = await field.count() > 0;
      if (typing) await field.fill('मेरी list');
      const focused = await page.evaluateHandle(() => document.activeElement);

      await switchLanguage(page);
      await expect(toggle(page)).toHaveText('English');
      await expect(panel).toHaveAttribute('data-same', '');
      expect(await focused.evaluate((element) => element === document.activeElement)).toBe(true);
      if (typing) await expect(field).toHaveValue('मेरी list');
      const hindi = await wordsOn(page, at);
      expect(hindi.length).toBe(english.length);
      expect(hindi.filter((words, i) => words === english[i] && !SAME.has(words) && !/^(APJ gate\. |\d{3}$)/.test(words))).toEqual([]);
      expect(await wrongLanguage(page)).toEqual([]);
      expect(await cutOff(page, at)).toEqual([]);

      await switchLanguage(page);
      await expect(toggle(page)).toHaveText('हिन्दी');
      expect(await wordsOn(page, at)).toEqual(english);
    });
  }
}

/** Makes Hindi letters as wide as on a device with a Hindi font, or as on one without, whatever this computer has. */
async function hindiFont(page: Page, there: boolean): Promise<void> {
  await page.addInitScript((there) => {
    const context = CanvasRenderingContext2D.prototype;
    context.measureText = new Proxy(context.measureText, {
      apply: (measure, canvas, args) => {
        const real = Reflect.apply(measure, canvas, args) as TextMetrics;
        return ['क', 'ष', 'क्ष'].includes(args[0]) ? { width: args[0] === 'क्ष' ? (there ? 60 : 150) : 50 } : real;
      },
    });
  }, there);
}

const useHindi = (page: Page) => page.addInitScript(() => localStorage.setItem('language', 'hi'));

for (const font of [true, false]) {
  test(`the printed page is in ${font ? 'Hindi' : 'English with a note when the device has no font for Hindi'}`, async ({ page }) => {
    await hindiFont(page, font);
    await withoutMap(page);
    await useHindi(page);
    await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'yes'; }; });
    await page.goto('/');
    await expect(toggle(page)).toHaveText('English');
    await press(page, '#print-button');
    const picker = page.locator('#print-picker');
    await picker.getByRole('checkbox', { name: 'सभी चुनें' }).press('Space');
    for (const place of ['महात्मा गाँधी केन्द्रीय पुस्तकालय', 'Cafe Coffee Day']) await picker.getByRole('checkbox', { name: place }).press('Space');
    await picker.locator('.print-confirm').click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
    await page.emulateMedia({ media: 'print' });
    const sheet = page.locator('.print-sheet');
    await expect(sheet).toBeVisible();
    expect(await wrongLanguage(page)).toEqual([]);
    if (font) {
      await expect(sheet.locator('.print-title')).toHaveText(/^Naksha · आईआईटी रुड़की/);
      await expect(sheet.locator('h3')).toHaveText(['शैक्षणिक', 'खान-पान']);
      await expect(sheet.locator('.print-index p')).toHaveText(['1. महात्मा गाँधी केन्द्रीय पुस्तकालय', '2. Cafe Coffee Day']);
      await expect(sheet.locator('.print-no-font')).toBeHidden();
    } else {
      await expect(sheet.locator('.print-no-font')).toHaveText('This device has no font for Hindi, so this is in English.');
      expect(await sheet.innerText()).not.toMatch(/[\u0900-\u097f]/);
    }
  });

  test(`the QR cards have ${font ? 'Hindi' : 'English'} names on a device ${font ? 'with' : 'without'} a font for Hindi`, async ({ page }) => {
    await hindiFont(page, font);
    await useHindi(page);
    await page.addInitScript(() => {
      const drawn: string[] = [];
      Object.assign(window, { drawn });
      const context = CanvasRenderingContext2D.prototype;
      context.fillText = new Proxy(context.fillText, {
        apply: (fill, canvas, args) => { drawn.push(args[0]); return Reflect.apply(fill, canvas, args); },
      });
    });
    await page.goto('/cards.html#list=Trip/central-library,cafe-coffee-day');
    await expect(toggle(page)).toHaveText('English');
    await expect(page.locator('#card-count')).toHaveText('2 कार्ड');
    // The labels have the name that's on the card.
    const name = font ? 'महात्मा गाँधी केन्द्रीय पुस्तकालय' : 'Mahatma Gandhi Central Library';
    await expect(page.getByRole('img', { name: `${name} का QR कार्ड`, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `${name} के कार्ड का PNG`, exact: true })).toBeVisible();
    await expect(page.locator('#cards-no-font')).toBeVisible({ visible: !font });
    const drawn = () => page.evaluate(() => (window as unknown as { drawn: string[] }).drawn.join(' '));
    if (font) await expect.poll(drawn).toContain('महात्मा गाँधी');
    else await expect.poll(drawn).toContain('Mahatma Gandhi');
    if (!font) expect(await drawn()).not.toMatch(/[\u0900-\u097f]/);
    expect(await wrongLanguage(page)).toEqual([]);
    expect(await cutOff(page, 'body')).toEqual([]);
  });
}

for (const [name, hash] of [
  ['the QR cards', ''],
  ['the QR cards of a list', '#list=Trip/central-library,sbi,gone'],
  ["a pin's QR card", `#pin=${PIN}/Tea%20stall`],
  ['the QR card of a pin without a name', `#pin=${PIN}`],
  ['a broken pin link', '#pin=NOTAPIN'],
] as const) {
  test(`${name} change language in place`, async ({ page }) => {
    await hindiFont(page, true);
    await page.goto(`/cards.html${hash}`);
    await expect(toggle(page)).toHaveText('हिन्दी');
    if (hash !== '#pin=NOTAPIN') await expect(page.locator('canvas:visible').first()).toBeVisible();
    const english = await wordsOn(page, 'body');
    expect(await cutOff(page, 'body')).toEqual([]);
    const title = await page.title();
    const search = page.locator('#card-search');
    if (!hash.startsWith('#pin')) await search.fill('library');

    await switchLanguage(page);
    await expect(toggle(page)).toHaveText('English');
    await expect(page).toHaveTitle(/[\u0900-\u097f]/);
    if (!hash.startsWith('#pin')) {
      await expect(search).toHaveValue('library');
      await search.fill('');
    }
    const hindi = await wordsOn(page, 'body');
    expect(hindi.length).toBe(english.length);
    expect(hindi.filter((words, i) => words === english[i] && !SAME.has(words) && !/^(PNG|PDF)$/.test(words))).toEqual([]);
    expect(await wrongLanguage(page)).toEqual([]);
    expect(await cutOff(page, 'body')).toEqual([]);

    await switchLanguage(page);
    await expect(toggle(page)).toHaveText('हिन्दी');
    expect(await wordsOn(page, 'body')).toEqual(english);
    await expect(page).toHaveTitle(title);
  });
}

for (const font of [true, false]) {
  test(`the card of a pin without a name is described as it is drawn ${font ? 'with' : 'without'} a font for Hindi`, async ({ page }) => {
    await hindiFont(page, font);
    await useHindi(page);
    await page.goto(`/cards.html#pin=${PIN}`);
    await expect(toggle(page)).toHaveText('English');
    await expect(page.locator('#pin-card canvas')).toHaveAttribute(
      'aria-label', `${font ? 'लगाया गया पिन' : 'Dropped pin'} का QR कार्ड, DIGIPIN CPM 235J P5M`,
    );
  });
}

test('the drawing of the rooms changes language too', async ({ page }) => {
  await page.goto('/#room=apj-abdul-kalam-block/004');
  const drawing = page.locator('.room-panel svg');
  await expect(drawing).toContainText('Toilets');
  await switchLanguage(page);
  await expect(drawing).toContainText('शौचालय');
  await expect(drawing).not.toContainText('Toilets');
});

test('a backup made in Hindi opens in English', async ({ page }) => {
  const openList = () => expect(async () => {
    if (!await page.locator('#place-list').isVisible()) await press(page, '#place-list-button');
    await expect(page.locator('#place-list')).toBeVisible({ timeout: 500 });
  }).toPass();
  await useHindi(page);
  await page.goto('/');
  await expect(toggle(page)).toHaveText('English');
  await openList();
  const waiting = page.waitForEvent('download');
  await page.locator('#place-list').getByRole('button', { name: 'सूचियाँ फ़ाइल में सहेजें' }).click();
  const file = await (await waiting).path();
  await page.keyboard.press('Escape');
  await switchLanguage(page);
  await expect(toggle(page)).toHaveText('हिन्दी');
  await page.evaluate(() => localStorage.removeItem('naksha.named-lists.v1'));
  await page.addInitScript(() => localStorage.setItem('language', 'en'));
  await page.reload();
  await openList();
  await page.locator('#place-list input[type="file"]').setInputFiles(file);
  await expect(page.locator('#place-list').getByText(/already saved|^Imported 1 list/)).toBeVisible();
});
