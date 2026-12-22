import { EVENT_HASH_PREFIX } from './event-link.ts';
import { LIST_HASH_PREFIX } from './list-link.ts';

/**
 * Parses a place id from a URL hash (for example "#central-library" -> "central-library").
 * Returns undefined when the hash is empty or cannot be decoded.
 */
export function parsePlaceId(hash: string): string | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Pin, event and list links have their own hash prefixes.
  if (['pin=', EVENT_HASH_PREFIX, LIST_HASH_PREFIX].some((prefix) => trimmed.startsWith(prefix))) return undefined;

  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded || undefined;
  } catch {
    return undefined;
  }
}

/** Reads `/place/<id>/` independently of the existing hash based selection. */
export function parsePlacePath(pathname: string): string | undefined {
  const match = /(?:^|\/)place\/([^/]+)\/?$/.exec(pathname);
  if (!match) return undefined;
  try { return decodeURIComponent(match[1]!).trim() || undefined; } catch { return undefined; }
}

/** Hash selection wins when present; clearing it on a place page returns to that page's place. */
export function selectedPlaceId(pathname: string, hash: string): string | undefined {
  // A dropped pin or a list on a place page isn't the page's place.
  if (hash.startsWith('#pin=') || hash.startsWith(`#${LIST_HASH_PREFIX}`)) return undefined;
  return parsePlaceId(hash) ?? parsePlacePath(pathname);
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
