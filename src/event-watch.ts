import { eventsOnDay, eventsToShow, groupByPlace, nextChange, type CampusEvent } from './events.ts';
import { resolveViewTime } from './preview-time.ts';

export interface EventWatch<T extends CampusEvent = CampusEvent> {
  /** What's on at a place, in order. Undefined when nothing is. */
  at(placeId: string): T[] | undefined;
  /** Updates the day and timer without redrawing, so callers can update related watches together. */
  setPreviewDay(day: string | null): void;
  /** Updates the previewed instant and timer without redrawing, so callers can update related watches together. */
  setPreviewTime(time: number | null): void;
  /** Works out what's on again, e.g. after a laptop wakes up, as timers pause while it sleeps. */
  refresh(): void;
}

/**
 * Keeps track of what's on at each place today, or at the previewed time/day, and calls
 * `onChange` whenever that may have changed. It doesn't need the map, so the
 * list of places can use it too.
 */
export function watchEvents<T extends CampusEvent>(
  events: T[],
  previewDay: string | null,
  onChange: () => void,
  previewTime: number | null = null,
): EventWatch<T> {
  let byPlace = new Map<string, T[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function update(): void {
    const view = resolveViewTime(previewDay, previewTime, Date.now());
    byPlace = groupByPlace(view.now !== null ? eventsToShow(events, view.now) : eventsOnDay(events, view.day));
    clearTimeout(timer);
    // Only live views change on their own as time passes.
    if (view.isLive) timer = setTimeout(refresh, nextChange(events, view.now!) - view.now!);
  }

  function refresh(): void {
    update();
    onChange();
  }

  update();
  return {
    at: (placeId) => byPlace.get(placeId),
    setPreviewDay(day) {
      previewDay = day;
      update();
    },
    setPreviewTime(time) {
      previewTime = time;
      update();
    },
    refresh,
  };
}
