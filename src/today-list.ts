// The "What's on" button and its list of the day's events.
import { eventsOnDay, eventsToShow, formatDay, istDay, nextChange, nextEventDay, previewDayFrom, type Schedule } from './events.ts';
import type { EventRow } from './events-today.ts';
import type { Place } from './places.ts';
import { resolveViewTime } from './preview-time.ts';
import { put, say } from './text.ts';

/** What the list says. Closures use the same list as events, with their own words. */
export interface ListText<T> {
  /** The button's words, before the count. */
  heading(previewDay: string | null): string;
  rows(shown: T[], places: Place[], now: number | null, getPlaceName?: (place: Place) => string): EventRow[];
  onDay?(events: T[], day: string): T[];
  /** What starts soon after a day, for a "Coming up" part under that day's. */
  afterDay?(events: T[], day: string): T[];
  comingUpRows?(comingUp: T[], places: Place[]): EventRow[];
  onRefresh?(shown: T[], comingUp: T[]): void;
}

function eventDatePicker(onChoose: (day: string | null) => void) {
  const form = document.createElement('form');
  form.className = 'event-date-picker open-at-controls';
  const label = document.createElement('label');
  label.htmlFor = 'event-date';
  label.textContent = 'Date in Roorkee';
  const input = document.createElement('input');
  input.id = label.htmlFor;
  input.type = 'date';
  input.required = true;
  input.max = '9999-12-31';
  const show = document.createElement('button');
  show.type = 'submit';
  show.textContent = 'Show events';
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = 'Back to today';
  back.addEventListener('click', () => onChoose(null));
  let upcomingDay: string | null = null;
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'event-next-day';
  next.addEventListener('click', () => {
    if (upcomingDay) onChoose(upcomingDay);
  });
  const noLater = document.createElement('span');
  noLater.className = 'event-no-later';
  noLater.textContent = 'No later scheduled events.';
  form.append(label, input, show, back, next, noLater);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const day = previewDayFrom(new URLSearchParams({ date: input.value }).toString());
    if (day) onChoose(day);
  });

  return {
    form,
    sync(day: string | null) {
      input.value = day ?? istDay(Date.now());
      if (!day && document.activeElement === back) input.focus();
      back.hidden = day === null;
    },
    syncNext(upcoming: string | null, onNextHidden: () => void) {
      upcomingDay = upcoming;
      if (upcoming) {
        next.textContent = `Next event day (${formatDay(upcoming)})`;
        next.hidden = false;
        noLater.hidden = true;
      } else {
        if (document.activeElement === next) onNextHidden();
        next.hidden = true;
        noLater.hidden = false;
      }
    },
  };
}

export interface ResolvedTodayList<T> {
  shown: T[];
  headingDay: string | null;
  noteNow: number | null;
  isLive: boolean;
}

/** Chooses which items, heading day, and note timestamp a list should display. */
export function resolveTodayList<T extends Schedule>(
  events: T[],
  previewDay: string | null,
  previewTime: number | null,
  liveNow: number,
  onDay: (events: T[], day: string) => T[] = eventsOnDay,
): ResolvedTodayList<T> {
  const view = resolveViewTime(previewDay, previewTime, liveNow);
  const shown = view.now !== null ? eventsToShow(events, view.now) : onDay(events, view.day);
  return { shown, headingDay: view.headingDay, noteNow: view.now, isLive: view.isLive };
}

/** Keeps the list up to date. A list with a date picker is available even on quiet days. */
export function setUpTodayList<T extends Schedule>(
  button: HTMLButtonElement,
  dialog: HTMLDialogElement,
  events: T[],
  places: Place[],
  previewDay: string | null,
  onChoose: (place: Place) => void,
  text: ListText<T>,
  onChooseDay?: (day: string | null) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  previewTime: number | null = null,
): { setDay(day: string | null): void; setTime(time: number | null): void } {
  const title = document.createElement('h2');
  title.id = `${dialog.id}-title`;
  title.tabIndex = -1;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'place-list-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());

  const header = document.createElement('div');
  header.className = 'place-list-header';
  header.append(title, close);

  const list = document.createElement('ul');
  list.setAttribute('role', 'list');
  const body = document.createElement('div');
  body.className = 'place-list-body';
  body.append(list);
  const comingUpTitle = document.createElement('h3');
  comingUpTitle.id = `${dialog.id}-coming-up`;
  comingUpTitle.textContent = 'Coming up';
  const comingUpList = document.createElement('ul');
  comingUpList.setAttribute('role', 'list');
  comingUpList.setAttribute('aria-labelledby', comingUpTitle.id);
  const nothingToday = document.createElement('p');
  nothingToday.className = 'closure-list-empty';
  if (text.afterDay) body.append(nothingToday, comingUpTitle, comingUpList);
  const picker = onChooseDay && eventDatePicker(onChooseDay);
  const empty = document.createElement('p');
  const status = document.createElement('p');
  if (picker) {
    empty.className = 'event-list-empty';
    empty.setAttribute('role', 'status');
    body.append(empty);
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
  }

  dialog.setAttribute('aria-labelledby', title.id);
  dialog.append(header);
  if (picker) dialog.append(picker.form);
  dialog.append(body);
  if (picker) dialog.append(status);
  button.addEventListener('click', () => {
    const view = resolveViewTime(previewDay, previewTime, Date.now());
    picker?.sync(view.headingDay);
    picker?.syncNext(nextEventDay(events, view.day), () => title.focus());
    if (picker) status.textContent = '';
    dialog.showModal();
    body.scrollTop = 0;
    title.focus();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastShownCount = 0;
  function listRow(item: T, row: EventRow): HTMLLIElement {
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.dataset.key = String(events.indexOf(item));
    choose.disabled = !row.choose && !row.placeName;
    const name = document.createElement('strong');
    name.textContent = row.title;
    // The place name is the part that gives way when the line is too long.
    const time = document.createElement('span');
    time.className = 'place-event-time';
    time.textContent = row.time;
    const place = document.createElement('span');
    place.className = 'today-row-place';
    put(place, row.placeName ? `· ${row.placeName}` : '');
    const details = document.createElement('span');
    details.className = 'today-row-details';
    details.append(time, place);
    choose.title = `${row.title}, ${row.time}${row.placeName ? `, ${row.placeName}` : ''}`;
    choose.append(name, details);
    if (row.onNow) {
      const badge = document.createElement('span');
      badge.className = 'place-event-now';
      badge.textContent = 'On now';
      choose.append(badge);
    }
    if (row.note) {
      const note = document.createElement('span');
      note.className = 'event-venue-closed';
      note.textContent = row.note;
      choose.title += `. ${row.note}`;
      // The space keeps the note apart from the place's name for a screen reader.
      choose.append(' ', note);
    }
    choose.addEventListener('click', () => {
      dialog.close();
      if (row.choose) row.choose();
      else onChoose(places.find((place) => place.properties.id === row.placeId)!);
    });
    const element = document.createElement('li');
    element.append(choose);
    return element;
  }

  function refresh(): void {
    const now = Date.now();
    const view = resolveViewTime(previewDay, previewTime, now);
    const { shown, headingDay, noteNow, isLive } = resolveTodayList(events, previewDay, previewTime, now, text.onDay);
    const upcoming = picker ? nextEventDay(events, view.day) : null;
    const comingUp = text.afterDay?.(events, view.day) ?? [];
    lastShownCount = shown.length;
    // Rebuilding the list drops focus, so remember which row had it.
    const focused = body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;

    title.textContent = text.heading(headingDay);
    say(button, (words) => {
      if (picker) return words.browseEvents;
      return shown.length ? words.closedPlaces(shown.length) : words.plannedClosures(comingUp.length);
    });
    if (picker) {
      picker.syncNext(upcoming, () => title.focus());
      empty.textContent = shown.length ? '' : headingDay ? 'No events on this date.' : 'No upcoming events today.';
      empty.hidden = shown.length > 0;
    }
    list.replaceChildren(...text.rows(shown, places, noteNow, getPlaceName).map((row, index) => listRow(shown[index]!, row)));
    comingUpList.replaceChildren(...(text.comingUpRows?.(comingUp, places) ?? []).map((row, index) => listRow(comingUp[index]!, row)));
    comingUpTitle.hidden = comingUpList.hidden = comingUp.length === 0;
    nothingToday.textContent = headingDay ? 'Nothing is closed on this date.' : 'Nothing is closed today.';
    nothingToday.hidden = shown.length > 0;

    button.hidden = !picker && shown.length + comingUp.length === 0;
    if (dialog.open && button.hidden) dialog.close();
    else if (focused) ([...body.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].find((b) => b.dataset.key === focused) ?? title).focus();

    clearTimeout(timer);
    // Only live lists change on their own as time passes.
    if (isLive) timer = setTimeout(refresh, nextChange(events, now) - now);
    text.onRefresh?.(shown, comingUp);
  }

  refresh();
  // Timers are paused while a laptop sleeps, so check again when the page comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  return {
    setDay(day) {
      previewDay = day;
      picker?.sync(resolveViewTime(previewDay, previewTime, Date.now()).headingDay);
      refresh();
      if (picker && dialog.open) {
        status.textContent =
          lastShownCount > 0 ? `${title.textContent}. ${lastShownCount} ${lastShownCount === 1 ? 'event' : 'events'}.` : '';
      }
    },
    setTime(time) {
      previewTime = time;
      picker?.sync(resolveViewTime(previewDay, previewTime, Date.now()).headingDay);
      refresh();
    },
  };
}
