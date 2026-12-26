import type { ExpressionSpecification } from 'maplibre-gl';
import type { LngLat } from './campus.ts';
import type { SharedList } from './list-link.ts';
import type { ListedPlace, Place } from './places.ts';
import type { ScreenRect } from './popup-placement.ts';

/** The places a search found, or the places in a list, shown together on the map. */
export interface SearchHighlight {
  query: string;
  places: ListedPlace[];
  /** Set for a list, with the hash that shows it again. */
  list?: SharedList & { hash: string };
}

/** "Show all" is only worth offering when a search finds more than one place. */
export function canShowAll(matches: readonly Place[]): boolean {
  return matches.length >= 2;
}

/** "Show all 11 on the map" */
export function showAllLabel(count: number): string {
  return `Show all ${count} on the map`;
}

/** The matches the map can show, and how many the category or Open now filters hide. */
export function splitByFilters<P extends ListedPlace>(
  matches: readonly P[],
  isShown: (place: P) => boolean,
): { shown: P[]; hidden: number } {
  const shown = matches.filter(isShown);
  return { shown, hidden: matches.length - shown.length };
}

/**
 * 'Showing 11 places for "hostel"', or 'Showing 4 of 6, 2 are hidden by your
 * filters' when the legend or Open now hides some of them.
 */
export function searchNoteText(query: string, total: number, shown: number): string {
  const hidden = total - shown;
  if (hidden > 0) {
    return `Showing ${shown} of ${total}, ${hidden} ${hidden === 1 ? 'is' : 'are'} hidden by your filters`;
  }
  return `Showing ${total} ${total === 1 ? 'place' : 'places'} for "${query.trim()}"`;
}

/** The south-west and north-east corners around the places, or undefined for none. */
export function matchBounds(places: readonly ListedPlace[]): [LngLat, LngLat] | undefined {
  if (!places.length) return undefined;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const { geometry: { coordinates: [lng, lat] } } of places) {
    west = Math.min(west, lng);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    north = Math.max(north, lat);
  }
  return [[west, south], [east, north]];
}

/** True for the dots and labels of the highlighted places. */
export function matchExpression(places: readonly ListedPlace[]): ExpressionSpecification {
  return ['in', ['get', 'id'], ['literal', places.map((place) => place.properties.id)]];
}

/**
 * The opacity for a layer: matches stay as they are and the rest fade.
 * Without a highlight everything is fully drawn.
 */
export function highlightOpacity(highlight: SearchHighlight | undefined, faded = 0.25): ExpressionSpecification | number {
  if (!highlight) return 1;
  return ['case', matchExpression(highlight.places), 1, faded];
}

/**
 * Which labels to draw. Normally less important places only get a label
 * when zoomed in. A highlighted place always gets one, and is placed first
 * so the labels of other places don't push it out.
 */
export function labelFilter(
  zoomFilter: ExpressionSpecification,
  placeFilter: ExpressionSpecification,
  highlight: SearchHighlight | undefined,
): ExpressionSpecification {
  const visibleAtZoom: ExpressionSpecification = highlight
    ? ['any', zoomFilter, matchExpression(highlight.places)]
    : zoomFilter;
  return ['all', visibleAtZoom, placeFilter];
}

export function labelSortKey(highlight: SearchHighlight | undefined): ExpressionSpecification {
  if (!highlight) return ['get', '_sortKey'];
  return ['case', matchExpression(highlight.places), ['-', ['get', '_sortKey'], 10_000], ['get', '_sortKey']];
}

type Padding = { top: number; right: number; bottom: number; left: number };

/**
 * Padding for fitting the matches into the part of the map that the title
 * card, legend and buttons don't cover. Each overlay is kept clear from the
 * edge where it takes the least map away. If that would leave too little
 * room, only the gap is kept, so the map can still move.
 */
export function fitPadding(
  covers: readonly ScreenRect[],
  { width, height }: { width: number; height: number },
  // Room for the name next to a dot, so it isn't cut off at the edge or
  // under the title card. Names sit beside dots, so the sides need more.
  gap = 40,
  sideGap = 72,
  minimum = 120,
): Padding {
  const padding: Padding = { top: gap, right: sideGap, bottom: gap, left: sideGap };
  for (const cover of covers) {
    const options: [keyof Padding, number, number][] = [
      ['top', cover.bottom + gap, (cover.bottom + gap) * width],
      ['bottom', height - cover.top + gap, (height - cover.top + gap) * width],
      ['left', cover.right + sideGap, (cover.right + sideGap) * height],
      ['right', width - cover.left + sideGap, (width - cover.left + sideGap) * height],
    ];
    const [side, size] = options.reduce((best, option) => (option[2] < best[2] ? option : best));
    padding[side] = Math.max(padding[side], size);
  }
  if (width - padding.left - padding.right < minimum || height - padding.top - padding.bottom < minimum) {
    return { top: gap, right: sideGap, bottom: gap, left: sideGap };
  }
  return padding;
}
