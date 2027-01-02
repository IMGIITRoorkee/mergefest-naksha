import { en, type Text } from './text-en.ts';

/** The "how many places, updated when" line in the About panel. */
export function aboutStats(placeCount: number, updatedIso: string, text: Text = en): string {
  const date = new Date(updatedIso).toLocaleDateString(text.lang === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return text.aboutStats(placeCount, date);
}