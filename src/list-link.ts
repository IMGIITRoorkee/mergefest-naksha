export const LIST_HASH_PREFIX = 'list=';

/** A list of places read from a link. `skipped` counts ids that no longer lead to a place. */
export interface SharedList {
  name: string;
  placeIds: string[];
  skipped: number;
}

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
  // Ids never contain "/", so this also reads a link whose name an app has unescaped.
  const slash = content.lastIndexOf('/');
  if (slash < 0) return {};
  try {
    const name = decodeURIComponent(content.slice(0, slash)).trim();
    const ids = decodeURIComponent(content.slice(slash + 1)).split(',').map((id) => id.trim()).filter(Boolean);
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

/** "First week · 8 places", then how many the filters hide or the map no longer has. */
export function listNoteText({ name, placeIds, skipped }: SharedList, shown = placeIds.length): string {
  const count = (total: number) => `${total} ${total === 1 ? 'place' : 'places'}`;
  const parts = [name, count(placeIds.length)];
  const hidden = placeIds.length - shown;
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
