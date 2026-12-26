import type { Place } from './places.ts';

export type Language = 'en' | 'hi';

const LANGUAGE_KEY = 'language';

export function readLanguage(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Language {
  try {
    return storage?.getItem(LANGUAGE_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(lang: Language, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(LANGUAGE_KEY, lang);
  } catch {}
}

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function displayPlaceName({ properties }: { properties: Pick<Place['properties'], 'name' | 'name_hi'> }, lang: Language): string {
  return (lang === 'hi' && properties.name_hi) || properties.name;
}

export function placeLabelTextField(lang: Language): ['get', 'name'] | ['coalesce', ['get', 'name_hi'], ['get', 'name']] {
  return lang === 'hi' ? ['coalesce', ['get', 'name_hi'], ['get', 'name']] : ['get', 'name'];
}
