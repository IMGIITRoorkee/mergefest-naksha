import { expect, test, type Page } from '@playwright/test';
import { campusHeight, campusWidth } from '../../src/campus-projection.ts';

const library = 'Mahatma Gandhi Central Library';
const mainGate = 'Main Gate';
const centuryGate = 'Century Gate';
const overview = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">
  <path class="campus-boundary" d="M200 200 1500 200 1500 1650 200 1650Z"/>
  <path class="campus-roads" d="M300 300 1200 300"/>
  <path class="campus-paths" d="M600 300 600 500"/>
  <g class="campus-buildings"><path d="M600 500 750 500 750 600 600 600Z"/></g>
</svg>`;

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    if (url.pathname === '/map/campus.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body: overview });
    }
    // Keep the interactive map on its built-in style.
    if (url.pathname.startsWith('/map/')) return route.fulfill({ body: '' });
    return route.continue();
  });
  await page.addInitScript(() => {
    window.print = () => {
      const calls = Number(document.body.dataset.printCalls ?? 0);
      document.body.dataset.printCalls = String(calls + 1);
    };
  });
});

async function startWithoutWebgl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
  await page.goto('/');
  await expect(page.locator('#no-webgl')).toBeVisible();
}

function printButton(page: Page) {
  return page.getByRole('button', { name: 'Print', exact: true });
}

async function choosePlaces(page: Page, names: string[]): Promise<void> {
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await expect(picker).toBeVisible();
  await picker.getByRole('checkbox', { name: 'Select all' }).press('Space');
  await expect(picker.getByRole('button', { name: 'Print' })).toBeDisabled();
  for (const name of names) {
    await picker.getByRole('checkbox', { name, exact: true }).press('Space');
  }
  await picker.getByRole('button', { name: 'Print' }).press('Enter');
}

async function expectSheet(page: Page, calls: number, names: string[]): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-print-calls', String(calls));
  await expect(page.locator('.print-index p')).toHaveText(names.map((name, i) => `${i + 1}. ${name}`));
  await expect(page.locator('.print-map text')).toHaveText(names.map((_, i) => String(i + 1)));
  await expect(page.locator('.print-footer')).toContainText('© OpenStreetMap contributors');
}

test('prints selected places without WebGL2, restores focus, and replaces the selection', async ({ page }) => {
  await startWithoutWebgl(page);
  const button = printButton(page);
  await button.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Print campus map' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press('Control+p');
  await choosePlaces(page, [library, mainGate]);
  await expectSheet(page, 1, [library, mainGate]);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);
  await expect(page.locator('.print-no-background')).toHaveCount(0);
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);

  await button.click();
  await picker.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(button).toBeFocused();

  await button.press('Enter');
  await choosePlaces(page, [centuryGate]);
  await expectSheet(page, 2, [centuryGate]);
});

test('prints the bundled campus outline when the overview is missing', async ({ page }) => {
  await page.route('**/map/campus.svg', route => route.fulfill({ status: 404 }));
  await startWithoutWebgl(page);
  await printButton(page).press('Enter');
  await choosePlaces(page, [library, mainGate]);
  await expectSheet(page, 1, [library, mainGate]);
  await expect(page.locator('.print-map polygon.campus-outline')).toHaveAttribute('points', /\d+,\d+/);
  await expect(page.locator('.print-no-background')).toContainText('campus outline');
  await expect(page.locator('.print-map .campus-buildings')).toHaveCount(0);
});

test('prints the overview during context loss and returns to WebGL printing after recovery', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.fallback-label').first()).toBeVisible();
  const canvas = page.locator('.maplibregl-canvas');
  const loseContext = await canvas.evaluateHandle((element: HTMLCanvasElement) =>
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context'));
  await loseContext.evaluate(extension => extension!.loseContext());

  await expect(page.locator('#no-webgl')).toBeVisible();
  await printButton(page).press('Enter');
  await choosePlaces(page, [mainGate]);
  await expectSheet(page, 1, [mainGate]);
  await expect(page.locator('.print-map .campus-buildings path')).toHaveCount(1);

  await loseContext.evaluate(extension => extension!.restoreContext());
  await expect(page.locator('#no-webgl')).toBeHidden();
  await printButton(page).press('Enter');
  await choosePlaces(page, [library]);
  await expectSheet(page, 2, [library]);
  await expect(page.locator('.print-map img')).toHaveAttribute('src', /^data:image\/png/);
});
