import { expect, test, type Page } from '@playwright/test';
import { switchLanguage, toggle, withoutMap, wrongLanguage } from './hindi-page.ts';

test.use({ viewport: { width: 390, height: 800 } });

/** False makes the Hindi file fail, like without a connection. */
let online = true;
let loads = 0;

test.beforeEach(async ({ context, baseURL }) => {
  online = true;
  loads = 0;
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    if (/\/text-hi\b/.test(url.pathname)) {
      loads += 1;
      if (!online) return route.abort();
    }
    return route.continue();
  });
});

for (const view of ['map', 'text view'] as const) {
  const card = (page: Page) => page.locator(view === 'map' ? '.maplibregl-popup .place' : '#no-webgl-place-details');

  test(`an open place changes language in place in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.goto('/#central-library');
    const place = card(page);
    const summary = place.locator('.weekly-hours summary');
    await expect(summary).toHaveText('Weekly hours');
    const english = await place.innerText();
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(place.getByRole('table')).toBeVisible();
    // A mark that a redrawn card wouldn't have.
    await place.evaluate(element => element.setAttribute('data-same', ''));

    await switchLanguage(page);
    await expect(summary).toHaveText('पूरे हफ़्ते का समय');
    await expect(place).toHaveAttribute('data-same', '');
    await expect(summary).toBeFocused();
    await expect(place.getByRole('table')).toBeVisible();
    await expect(place.locator('h2')).toHaveText('महात्मा गाँधी केन्द्रीय पुस्तकालय');
    await expect(place.locator('.place-hours')).toHaveText(/^(खुला है|बंद है|आम तौर पर|24 घंटे|आज बंद)/);
    expect(await place.locator('th').first().evaluate(day => getComputedStyle(day, '::after').content)).toContain('आज');
    await expect(place.locator('th')).toHaveText([/वार$/, /वार$/, /वार$/, /वार$/, /वार$/, /वार$/, /वार$/]);
    await expect(place.getByRole('button', { name: 'महात्मा गाँधी केन्द्रीय पुस्तकालय को तारांकित करें' })).toBeVisible();
    await expect(place.getByRole('button', { name: 'सूची में जोड़ें' })).toBeVisible();
    if (view === 'map') await expect(place.getByRole('button', { name: 'मानचित्र पर सुधारें' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');

    await switchLanguage(page);
    await expect(summary).toHaveText('Weekly hours');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await place.innerText()).toBe(english);
  });

  test(`each line is marked with its language in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.goto('/#cafe-coffee-day');
    await expect(card(page)).toBeVisible();
    await switchLanguage(page);
    await expect(toggle(page)).toHaveText('English');
    await card(page).locator('details').evaluateAll(all => { for (const one of all) (one as HTMLDetailsElement).open = true; });
    // The name only comes in English.
    await expect(card(page).locator('h2')).toHaveAttribute('lang', 'en');
    expect(await wrongLanguage(page)).toEqual([]);

    await page.locator('#more-button').click();
    await page.locator('.legend-toggle').first().click();
    await expect(page.getByRole('checkbox', { name: /^खान-पान, \d+ स्थान$/ }).first()).toBeAttached();
    expect(await wrongLanguage(page)).toEqual([]);
    for (const button of ['#place-list-button', '#print-button', '#today-button']) {
      await page.locator(button).click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      expect(await wrongLanguage(page), button).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });

  test(`the Hindi fits at 390 px in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.addInitScript(() => localStorage.setItem('language', 'hi'));
    await page.goto('/#central-library');
    await expect(card(page).locator('.weekly-hours')).toBeVisible();
    await expect(toggle(page)).toHaveText('English');
    await card(page).locator('details').evaluateAll(all => { for (const one of all) (one as HTMLDetailsElement).open = true; });
    await page.locator('#more-button').click();
    const cut = await page.evaluate(() => [
      ...(document.documentElement.scrollWidth > innerWidth ? ['the page scrolls sideways'] : []),
      ...[...document.querySelectorAll('.title-card button, .place button, .place td, .place th, .legend-card button, #no-webgl button')]
        .filter(element => element.checkVisibility() && element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0
          && !element.closest('.saved-places, .place-list'))
        .map(element => element.textContent),
    ]);
    expect(cut).toEqual([]);
  });
}

for (const view of ['map', 'text view'] as const) {
  test(`a building from a shared list opens in Hindi in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    const ring = [[77.896, 29.866], [77.897, 29.866], [77.897, 29.867], [77.896, 29.866]];
    await page.route('**/buildings.json', route => route.fulfill({
      json: [{ name: 'Bose Block', osm: 'way/12', geometry: { type: 'Polygon', coordinates: [ring] } }],
    }));
    await page.addInitScript(() => localStorage.setItem('language', 'hi'));
    await page.goto(`/#list=Trip/${encodeURIComponent('building/way/12')},sbi`);
    await expect(toggle(page)).toHaveText('English');
    const building = page.getByRole('button', { name: 'Bose Block' }).first();
    await expect(building).toBeVisible();
    expect(await wrongLanguage(page)).toEqual([]);
    await building.click();
    const card = page.locator(view === 'map' ? '.maplibregl-popup' : '#no-webgl-pin');
    await expect(card.getByRole('button', { name: 'सूची में जोड़ें' })).toBeVisible();
    expect(await wrongLanguage(page)).toEqual([]);
    await switchLanguage(page);
    await expect(card.getByRole('button', { name: 'Add to list' })).toBeVisible();
    expect(await wrongLanguage(page)).toEqual([]);
  });

  test(`a time picked under Open at shows its hours in Hindi in the ${view}`, async ({ page }) => {
    if (view === 'text view') await withoutMap(page);
    await page.addInitScript(() => localStorage.setItem('language', 'hi'));
    await page.goto('/?time=2027-01-26T10:00+05:30#central-library');
    const hours = page.locator(view === 'map' ? '.maplibregl-popup .place-hours' : '#no-webgl-place-details .place-hours');
    await expect(hours).toHaveText(/[\u0900-\u097f]/);
    expect(await wrongLanguage(page)).toEqual([]);
    const hindi = await hours.innerText();
    await switchLanguage(page);
    await expect(hours).toHaveText(/^[^\u0900-\u097f]+$/);
    await switchLanguage(page);
    await expect(hours).toHaveText(hindi);
  });
}

test('the More button stays clear of the subtitle on a wide screen, in both languages', async ({ page }) => {
  await withoutMap(page);
  await page.setViewportSize({ width: 1000, height: 750 });
  await page.goto('/');
  // The panel is narrow beside the small map, which has no data here.
  await page.evaluate(() => document.body.classList.add('has-overview'));
  for (const more of ['More', 'और देखें']) {
    await expect(page.locator('#more-button')).toHaveText(more);
    const [words, button] = await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('.title-card h1 + p')!);
      return [range, document.querySelector('#more-button')!].map(part => part.getBoundingClientRect().toJSON() as DOMRect);
    });
    expect(words!.right).toBeLessThanOrEqual(button!.left);
    await switchLanguage(page);
  }
});

test('the Hindi only loads when someone wants it, and is there again on the next visit', async ({ page }) => {
  await page.goto('/');
  await expect(toggle(page)).toHaveText('हिन्दी');
  await page.locator('#more-button').click();
  await expect(page.locator('#place-list-button')).toHaveText('List of places');
  expect(loads).toBe(0);

  await toggle(page).click();
  await expect(page.locator('#place-list-button')).toHaveText('स्थानों की सूची');
  await expect(toggle(page)).toBeFocused();
  expect(loads).toBe(1);

  await page.reload();
  await expect(page.locator('#more-button')).toHaveText('और देखें');
  await expect(page.getByRole('combobox')).toHaveAttribute('placeholder', 'स्थान खोजें');
});

test('if the Hindi cannot load, the page stays in English and pressing the button tries again', async ({ page }) => {
  await page.goto('/#central-library');
  online = false;
  await page.locator('#more-button').click();
  await toggle(page).click();
  const notice = page.locator('#place-notice');
  await expect(notice).toContainText("Hindi couldn't load.");
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.maplibregl-popup h2')).toHaveText('Mahatma Gandhi Central Library');
  expect(await page.evaluate(() => localStorage.getItem('language'))).toBeNull();

  online = true;
  await toggle(page).click();
  await expect(page.locator('#place-list-button')).toHaveText('स्थानों की सूची');
  await expect(notice).toBeHidden();
});

test('the QR cards page drops the message that the Hindi could not load once it has', async ({ page }) => {
  online = false;
  await page.goto('/cards.html');
  await toggle(page).click();
  const status = page.locator('#download-status');
  await expect(status).toContainText("Hindi couldn't load.");

  online = true;
  await toggle(page).click();
  await expect(toggle(page)).toHaveText('English');
  await expect(status).toBeEmpty();
  // Nor does it come back with the next change.
  await toggle(page).click();
  await expect(toggle(page)).toHaveText('हिन्दी');
  await expect(status).toBeEmpty();
});

test('a message that a room could not load does not come back after a search', async ({ page, context }) => {
  await context.route(/\/room-panel\b/, route => route.abort());
  await page.goto('/#room=apj-abdul-kalam-block/004');
  const status = page.locator('#place-search-status');
  await expect(status).toHaveText('Room directions unavailable. Please try again.');
  await switchLanguage(page);
  await expect(status).toHaveText('कमरे तक का रास्ता अभी उपलब्ध नहीं है। फिर से कोशिश करें।');

  const search = page.getByRole('combobox');
  await search.fill('hostel');
  await expect(status).toHaveText(/^\d+ परिणाम$/);
  await switchLanguage(page);
  await expect(toggle(page)).toHaveText('हिन्दी');
  await expect(status).not.toContainText('Room directions');
  await search.fill('');
  await expect(status).toBeEmpty();
  await switchLanguage(page);
  await expect(toggle(page)).toHaveText('English');
  await expect(status).toBeEmpty();
});

test('search results and the note on the map are in Hindi', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('language', 'hi'));
  await page.goto('/');
  await expect(page.locator('#more-button')).toHaveText('और देखें');
  const search = page.getByRole('combobox');
  await search.fill('hostel');
  await expect(page.locator('#place-search-status')).toHaveText(/^\d+ परिणाम$/);
  await expect(page.getByRole('option').nth(1)).toContainText('भवन (छात्रावास)');
  expect(await wrongLanguage(page)).toEqual([]);
  await page.getByRole('option', { name: /^सभी \d+ मानचित्र पर दिखाएँ$/ }).click();
  const note = page.locator('#search-note');
  await expect(note).toContainText(/^"hostel" के लिए \d+ स्थान दिख रहे हैं/);
  await switchLanguage(page);
  await expect(note).toContainText(/^Showing \d+ places for "hostel"/);
  await search.fill('zzzz');
  await switchLanguage(page);
  await search.fill('zzzzz');
  await expect(page.locator('#place-search-status')).toHaveText('कोई स्थान नहीं मिला।');
});
