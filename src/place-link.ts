import { EVENT_HASH_PREFIX } from './event-link.ts';

/**
 * Parses a place id from a URL hash (for example "#central-library" -> "central-library").
 * Returns undefined when the hash is empty or cannot be decoded.
 */
export function parsePlaceId(hash: string): string | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Pin and event links have their own hash prefixes.
  if (trimmed.startsWith('pin=') || trimmed.startsWith(EVENT_HASH_PREFIX)) return undefined;

  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded || undefined;
  } catch {
    return undefined;
  }
}

/** Builds the URL hash for a place id. */
export function formatPlaceHash(id: string): string {
  return `#${encodeURIComponent(id)}`;
}

/**
 * Builds the full link to a place, keeping the path (e.g. PR previews) and query (e.g. `?date=`).
 */
export function placeShareUrl(
  location: Pick<Location, 'origin' | 'pathname' | 'search'>,
  id: string,
): string {
  return `${location.origin}${location.pathname}${location.search}${formatPlaceHash(id)}`;
}

/** Builds a relative URL with the hash cleared, preserving pathname (e.g. PR preview paths) and query. */
export function clearedPlaceUrl(location: Pick<Location, 'pathname' | 'search'>): string {
  return `${location.pathname}${location.search}`;
}
