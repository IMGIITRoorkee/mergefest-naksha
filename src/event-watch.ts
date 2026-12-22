import { eventsOnDay, eventsToShow, groupByPlace, nextChange, type CampusEvent } from './events.ts';

export interface EventWatch<T extends CampusEvent = CampusEvent> {
  /** What's on at a place, in order. Undefined when nothing is. */
  at(placeId: string): T[] | undefined;
  /** Updates the day and timer without redrawing, so callers can update related watches together. */
  setPreviewDay(day: string | null): void;
  /** Works out what's on again, e.g. after a laptop wakes up, as timers pause while it sleeps. */
  refresh(): void;
}

/**
 * Keeps track of what's on at each place today, or on `previewDay`, and calls
 * `onChange` whenever that may have changed. It doesn't need the map, so the
 * list of places can use it too.
 */
export function watchEvents<T extends CampusEvent>(
  events: T[],
  previewDay: string | null,
  onChange: () => void,
): EventWatch<T> {
  let byPlace = new Map<string, T[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function update(): void {
    const now = Date.now();
    byPlace = groupByPlace(previewDay ? eventsOnDay(events, previewDay) : eventsToShow(events, now));
    clearTimeout(timer);
    // A preview shows a whole day, so it never changes.
    if (!previewDay) timer = setTimeout(refresh, nextChange(events, now) - now);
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
    refresh,
  };
}
