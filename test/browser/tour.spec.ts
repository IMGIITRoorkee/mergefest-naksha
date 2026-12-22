import { expect, test, type Page } from '@playwright/test';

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
