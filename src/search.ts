import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';

export function normalizePlaceQuery(value: string): string {
  return value.toLowerCase().replace(/[\s.]+/gu, '');
}

function matchesSearchTerm({ category, keywords = [] }: Place['properties'], query: string): boolean {
  if (query.length < 3) return false;
  const matches = (term: string) => normalizePlaceQuery(term).startsWith(query);
  return CATEGORIES[category].searchTerms.some(matches) || keywords.some(matches);
}

export function findPlaces(places: readonly Place[], input: string): Place[] {
  const query = normalizePlaceQuery(input);
  if (!query) return [];

  const exact: Place[] = [];
  const prefixes: Place[] = [];
  const related: Place[] = [];
  for (const place of places) {
    const { name, aliases = [] } = place.properties;
    const normalizedAliases = aliases.map(normalizePlaceQuery);
    if (normalizePlaceQuery(name) === query || normalizedAliases.includes(query)) {
      exact.push(place);
      continue;
    }

    const words = name.split(/\s+/u);
    const nameMatches = words.some((_, index) => normalizePlaceQuery(words.slice(index).join('')).startsWith(query));
    if (nameMatches || normalizedAliases.some((alias) => alias.startsWith(query))) {
      prefixes.push(place);
    } else if (matchesSearchTerm(place.properties, query)) {
      related.push(place);
    }
  }
  return [...exact, ...prefixes, ...related];
}
