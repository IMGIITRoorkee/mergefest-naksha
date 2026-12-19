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
    const { name, name_hi, aliases = [] } = place.properties;
    const candidates = [name, ...(name_hi ? [name_hi] : []), ...aliases];
    const normalizedCandidates = candidates.map(normalizePlaceQuery);
    if (normalizedCandidates.includes(query)) {
      exact.push(place);
      continue;
    }

    const wordMatches = candidates.some((candidate) => {
      const words = candidate.split(/\s+/u);
      return words.some((_, index) => normalizePlaceQuery(words.slice(index).join('')).startsWith(query));
    });
    if (wordMatches) {
      prefixes.push(place);
    } else if (matchesSearchTerm(place.properties, query)) {
      related.push(place);
    }
  }
  return [...exact, ...prefixes, ...related];
}
