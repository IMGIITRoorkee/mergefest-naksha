// What the tests of the Hindi pages share.
import type { Page } from '@playwright/test';

export async function withoutMap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;
    canvas.getContext = new Proxy(canvas.getContext, {
      apply: (getContext, element, args) => args[0] === 'webgl2' ? null : Reflect.apply(getContext, element, args),
    });
  });
}

export const toggle = (page: Page) => page.locator('#lang-toggle');
/** Pressed from a script, as opening More would cover the popup and move the focus. */
export const switchLanguage = (page: Page) => toggle(page).evaluate((button: HTMLButtonElement) => button.click());

/** Visible words and labels whose `lang`, set on them or around them, isn't the language they're in. */
export const wrongLanguage = (page: Page) => page.evaluate(() => {
  const wrong: string[] = [];
  const check = (words: string | null | undefined, element: Element) => {
    // The two file types have a label around them, in the page's language.
    if (!words || !/[\p{L}\p{M}]{2}/u.test(words) || /^(PNG|PDF)$/.test(words)) return;
    const lang = /[\u0900-\u097f]/.test(words) ? 'hi' : 'en';
    if (element.closest('[lang]')!.getAttribute('lang') !== lang) wrong.push(words.trim());
  };
  for (const element of document.body.querySelectorAll('*')) {
    if (!element.checkVisibility() || element.closest('svg, script, style')) continue;
    check(element.getAttribute('aria-label'), element);
    for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE) check(node.textContent, element);
  }
  return wrong;
});

/** The visible words and labels, one per line, in order. */
export const wordsOn = (page: Page, selector: string) => page.locator(selector).evaluateAll((roots) => {
  const words: string[] = [];
  const add = (line: string | null | undefined) => {
    if (line && /[\p{L}\p{M}]{2}/u.test(line)) words.push(line.trim());
  };
  for (const root of roots) {
    for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!element.checkVisibility() || element.closest('svg, script, style')) continue;
      for (const name of ['aria-label', 'title', 'placeholder']) add(element.getAttribute(name));
      for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE) add(node.textContent);
    }
  }
  return words;
});

/** Buttons, headings and lines whose words are cut off, and whether the page scrolls sideways. */
export const cutOff = (page: Page, selector: string) => page.locator(selector).evaluateAll((roots) => [
  ...(document.documentElement.scrollWidth > innerWidth ? ['the page scrolls sideways'] : []),
  ...roots.flatMap((root) => [root, ...root.querySelectorAll('*')])
    .filter((element) => {
      if (!element.checkVisibility() || element.closest('svg, .sr-only') || !element.textContent?.trim()) return false;
      const { left, right, width } = element.getBoundingClientRect();
      return left < -1 || right > innerWidth + 1
        || (width > 1 && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline'
          && getComputedStyle(element).textOverflow !== 'ellipsis');
    })
    .map((element) => `${element.tagName} ${element.className} ${element.textContent!.trim().slice(0, 60)}`),
]);
