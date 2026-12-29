import type { Language } from './i18n.ts';
import { en, type Text } from './text-en.ts';

/** A line in the language it's given. Kept as a function, so it can change language while it's on the page. */
export type Line = (text: Text) => string;
type Where = 'text' | 'aria-label' | 'placeholder' | 'title' | 'alt' | 'data-today';

let current: Text = en;
const writers = new WeakMap<Element, Map<Where, Line>>();

/** The words in the language on screen. */
export const text = (): Text => current;

/** Which language a line is in, going by its letters. Many places only have an English name. */
export const langOf = (words: string): Language => (/[\u0900-\u097f]/.test(words) ? 'hi' : 'en');

/** Sets text that stays the same in both languages. It takes the place of a line that `say` put there. */
export function put(element: HTMLElement | SVGElement, words: string, where: Where = 'text'): void {
  writers.get(element)?.delete(where);
  show(element, words, where);
}

/** Sets text and says which language it's in, so a screen reader picks the right voice. */
function show(element: HTMLElement | SVGElement, words: string, where: Where = 'text'): void {
  // An empty line leaves the language to the element's other words.
  if (words) element.setAttribute('lang', langOf(words));
  if (where !== 'text') element.setAttribute(where, words);
  // Setting the same text again would make a screen reader repeat a status.
  else if (element.textContent !== words) element.textContent = words;
}

/** Sets text now, and again when the language changes. */
export function say<E extends HTMLElement | SVGElement>(element: E, write: Line, where: Where = 'text'): E {
  let own = writers.get(element);
  if (!own) {
    writers.set(element, own = new Map());
    element.setAttribute('data-say', '');
  }
  own.set(where, write);
  show(element, write(current), where);
  return element;
}

/** Names a button that only has an icon, for its tooltip and for screen readers. */
export function sayName<E extends HTMLElement>(button: E, write: Line): E {
  return say(say(button, write, 'title'), write, 'aria-label');
}

/**
 * Switches the language of everything on the page. Only the words change, so focus, scrolling and what's
 * open stay as they are. Text in index.html has its key in `data-text`,
 * `data-label` or `data-placeholder`.
 */
export function useText(next: Text): void {
  current = next;
  for (const element of document.querySelectorAll<HTMLElement>('[data-say], [data-text], [data-label], [data-placeholder]')) {
    const { text: key, label, placeholder } = element.dataset;
    if (key) show(element, next[key as 'more']);
    if (label) show(element, next[label as 'more'], 'aria-label');
    if (placeholder) show(element, next[placeholder as 'more'], 'placeholder');
    writers.get(element)?.forEach((write, where) => show(element, write(next), where));
  }
}
