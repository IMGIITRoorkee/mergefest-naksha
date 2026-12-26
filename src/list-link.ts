export const LIST_HASH_PREFIX = 'list=';

/** A list of places read from a link. `skipped` counts ids that no longer lead to a place. */
export interface SharedList {
  name: string;
  placeIds: string[];
  skipped: number;
  /** The building list couldn't load, so the buildings that need it can't be shown yet. */
  failed?: boolean;
}

// Only a building's id has "/", and an app can unescape it, so everything else ends the name.
const LIST_CONTENT = /^(.*?)\/((?:building\/(?:way|relation)\/|[^/])*)$/;

/** Builds "#list=First%20week/main-building,sbi". A "/" or "," in the name is escaped. */
export function formatListHash(name: string, placeIds: readonly string[]): string {
  return `#${LIST_HASH_PREFIX}${encodeURIComponent(name)}/${placeIds.map(encodeURIComponent).join(',')}`;
}

/**
 * Reads a list link, following renamed places with `resolve`. Returns undefined
 * for other links, and no `list` when a list link is damaged, e.g. cut short.
 */
export function resolveListLink(
  hash: string,
  resolve: (id: string) => string | undefined,
): { list?: SharedList } | undefined {
  const value = hash.replace(/^#/, '').trim();
  if (!value.startsWith(LIST_HASH_PREFIX)) return undefined;
  const content = value.slice(LIST_HASH_PREFIX.length);
  // This also reads a link whose name an app has unescaped.
  const parts = LIST_CONTENT.exec(content);
  if (!parts) return {};
  try {
    const name = decodeURIComponent(parts[1]!).trim();
    const ids = decodeURIComponent(parts[2]!).split(',').map((id) => id.trim()).filter(Boolean);
    if (!name || !ids.length) return {};
    const found = [...new Set(ids)].map(resolve);
    const placeIds = [...new Set(found.filter((id) => id !== undefined))];
    return { list: { name, placeIds, skipped: found.filter((id) => id === undefined).length } };
  } catch {
    return {};
  }
}

/**
 * The full link to a list. It holds only the name and the place ids, so the
 * sharer's `?date=` or `?time=` preview and the place page they're on are left out.
 */
export function listShareUrl(
  location: Pick<Location, 'origin' | 'pathname'>,
  name: string,
  placeIds: readonly string[],
): string {
  const path = location.pathname.replace(/\/place\/[^/]+\/?$/, '/');
  return `${location.origin}${path}${formatListHash(name, placeIds)}`;
}

/**
 * The full link to `cards.html` filtered to a list. Leaves out query parameters
 * and normalizes `/place/<id>/` or trailing `*.html` paths.
 */
export function listCardsUrl(
  location: Pick<Location, 'origin' | 'pathname'>,
  name: string,
  placeIds: readonly string[],
): string {
  const base = location.pathname
    .replace(/\/place\/[^/]+\/?$/, '/')
    .replace(/\/[^/]+\.html$/, '/');
  const dir = base.endsWith('/') ? base : `${base}/`;
  return `${location.origin}${dir}cards.html${formatListHash(name, placeIds)}`;
}

/**
 * "First week · 8 places", then how many the filters hide, haven't loaded or the map no longer has.
 * `found` counts the ones that have loaded, and `shown` the ones of those that the filters show.
 */
export function listNoteText({ name, placeIds, skipped, failed }: SharedList, shown = placeIds.length, found = placeIds.length): string {
  const count = (total: number) => `${total} ${total === 1 ? 'place' : 'places'}`;
  const parts = [name, count(placeIds.length)];
  const waiting = placeIds.length - found;
  if (waiting) parts.push(failed ? `${waiting} couldn't load, open the list again to retry` : `loading ${waiting} more…`);
  const hidden = found - shown;
  if (hidden > 0) parts.push(`${hidden} hidden by your filters`);
  if (skipped > 0) parts.push(`${count(skipped)} skipped, no longer on the map`);
  return parts.join(' · ');
}

/** Why a list link can't be shown, or undefined when it can. */
export function listLinkProblem(list: SharedList | undefined): string | undefined {
  if (!list) return 'This list link is incomplete. Ask for it to be sent again.';
  if (!list.placeIds.length) return `None of the places in "${list.name}" are on the map any more.`;
  return undefined;
}
