import type { Language } from './i18n.ts';
import { en, type Text } from './text-en.ts';

type Write = (text: Text) => string;
type Where = 'text' | 'aria-label' | 'placeholder' | 'title' | 'data-today';

let current: Text = en;
const writers = new WeakMap<Element, Map<Where, Write>>();

/** The words in the language on screen. */
export const text = (): Text => current;

/** Which language a line is in, going by its letters. Many places only have an English name. */
export const langOf = (words: string): Language => (/[\u0900-\u097f]/.test(words) ? 'hi' : 'en');

/** Sets text and says which language it's in, so a screen reader picks the right voice. */
export function put(element: HTMLElement, words: string, where: Where = 'text'): void {
  element.lang = langOf(words);
  if (where !== 'text') element.setAttribute(where, words);
  // Setting the same text again would make a screen reader repeat a status.
  else if (element.textContent !== words) element.textContent = words;
}

/** Sets text now, and again when the language changes. */
export function say<E extends HTMLElement>(element: E, write: Write, where: Where = 'text'): E {
  let own = writers.get(element);
  if (!own) {
    writers.set(element, own = new Map());
    element.setAttribute('data-say', '');
  }
  own.set(where, write);
  put(element, write(current), where);
  return element;
}

/**
 * Switches the language of everything on the page. Only the words change, so focus, scrolling and what's
 * open stay as they are. Text in index.html has its key in `data-text` or `data-label`.
 */
export function useText(next: Text): void {
  current = next;
  for (const element of document.querySelectorAll<HTMLElement>('[data-say], [data-text], [data-label]')) {
    const { text: key, label } = element.dataset;
    if (key) put(element, next[key as 'more']);
    if (label) put(element, next[label as 'more'], 'aria-label');
    writers.get(element)?.forEach((write, where) => put(element, write(next), where));
  }
}
