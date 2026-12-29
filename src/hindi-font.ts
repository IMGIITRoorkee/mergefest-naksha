// Printed pages and QR cards use the device's own font for Hindi. Nearly every phone and computer has one.
// Without one, Hindi letters come out as empty boxes, so those are made in English instead.
import type { Language } from './i18n.ts';

/**
 * Whether Hindi letters are drawn and joined. In every Hindi font क्ष is one joined letter, which is narrower
 * than क and ष next to each other. Two or three empty boxes are at least as wide.
 */
export function joinsHindi(widthOf: (text: string) => number): boolean {
  return widthOf('क्ष') < 0.95 * (widthOf('क') + widthOf('ष'));
}

let found: boolean | undefined;

/** Whether this device can draw words in a language. The answer is measured once, the first time Hindi is wanted. */
export function canDraw(lang: Language): boolean {
  if (lang === 'en') return true;
  if (found !== undefined) return found;
  const context = document.createElement('canvas').getContext('2d');
  // Without a canvas nothing says that the font is missing.
  if (!context) return true;
  context.font = '100px system-ui, sans-serif';
  return (found = joinsHindi((text) => context.measureText(text).width));
}
