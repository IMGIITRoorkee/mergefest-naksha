import type { ScreenRect } from './popup-placement.ts';

type Size = { width: number; height: number };

const area = (rect: ScreenRect) => Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);

/**
 * The part of the map that the cards don't cover, in map pixels.
 * Each card is cut away from the side that keeps the most map: a card along the top
 * takes the top off, a card in a corner takes off its side. The biggest card goes first.
 */
export function freeArea(covers: readonly ScreenRect[], { width, height }: Size, gap = 16): ScreenRect {
  let free: ScreenRect = { left: 0, top: 0, right: width, bottom: height };
  const onMap = covers
    .map((cover) => ({
      left: Math.max(cover.left, 0), top: Math.max(cover.top, 0),
      right: Math.min(cover.right, width), bottom: Math.min(cover.bottom, height),
    }))
    .filter((cover) => area(cover) > 0)
    .sort((a, b) => area(b) - area(a));
  for (const cover of onMap) {
    if (cover.right <= free.left || cover.left >= free.right || cover.bottom <= free.top || cover.top >= free.bottom) continue;
    const best = [
      { ...free, top: Math.max(free.top, cover.bottom + gap) },
      { ...free, bottom: Math.min(free.bottom, cover.top - gap) },
      { ...free, left: Math.max(free.left, cover.right + gap) },
      { ...free, right: Math.min(free.right, cover.left - gap) },
    ].reduce((a, b) => (area(b) > area(a) ? b : a));
    // A card that covers the whole map leaves nothing to keep clear of.
    if (area(best) > 0) free = best;
  }
  return free;
}

/** The camera offset that puts the map's centre point in the middle of the free area. */
export function freeAreaOffset(free: ScreenRect, { width, height }: Size): [number, number] {
  return [Math.round((free.left + free.right - width) / 2), Math.round((free.top + free.bottom - height) / 2)];
}
