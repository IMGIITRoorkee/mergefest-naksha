import { istDay } from './events.ts';

export interface ViewTime {
  /** IST calendar date (`YYYY-MM-DD`) being displayed. */
  day: string;
  /** Instant in ms when viewing a specific time (`?time=` or live clock), or null for whole-day `?date=` preview. */
  now: number | null;
  /** Previewed IST date for headings/pickers, or null when following the live clock. */
  headingDay: string | null;
  /** True only when following the live clock (no `?time=` and no `?date=`). */
  isLive: boolean;
}

/**
 * Single source of truth for which time/day events, closures, and the holiday notice show.
 * Precedence: `?time=` (previewTime) > `?date=` (previewDay) > live clock (liveNow).
 */
export function resolveViewTime(
  previewDay: string | null,
  previewTime: number | null,
  liveNow: number,
): ViewTime {
  if (previewTime !== null) {
    const day = istDay(previewTime);
    return { day, now: previewTime, headingDay: day, isLive: false };
  }
  if (previewDay !== null) {
    return { day: previewDay, now: null, headingDay: previewDay, isLive: false };
  }
  return { day: istDay(liveNow), now: liveNow, headingDay: null, isLive: true };
}
