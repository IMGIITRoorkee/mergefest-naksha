// The list of events in a place's popup.
import { eventCalendar } from './calendar.ts';
import { eventShareUrl } from './event-link.ts';
import { venueClosedNote, type Closure } from './closures.ts';
import { formatEventTime, isOnNow, type CampusEvent } from './events.ts';
import { createLinkControl } from './share-place.ts';
import { put, say, type Line } from './text.ts';

/** Lists events under a heading. `now` is null when previewing another day, so nothing is marked "On now". */
export function eventList(
  events: CampusEvent[],
  heading: Line,
  now: number | null,
  venue: string,
  placeUrl: string,
  includeDate = false,
  closures: readonly Closure[] = [],
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'place-events';

  const title = document.createElement('h3');
  say(title, heading);

  const list = document.createElement('ul');
  for (const event of events) {
    const item = document.createElement('li');

    const time = document.createElement('span');
    time.className = 'place-event-time';
    say(time, (text) => formatEventTime(event, includeDate, text));
    item.append(time, ' ');

    if (event.url) {
      const link = document.createElement('a');
      link.href = event.url;
      link.target = '_blank';
      link.rel = 'noopener';
      put(link, event.title);
      item.append(link);
    } else {
      const name = document.createElement('span');
      put(name, event.title);
      item.append(name);
    }

    if (now !== null && isOnNow(event, now)) {
      const badge = document.createElement('span');
      badge.className = 'place-event-now';
      say(badge, (text) => text.onNow);
      item.append(' ', badge);
    }

    if (venueClosedNote(event, closures)) {
      const note = document.createElement('p');
      note.className = 'event-venue-closed';
      say(note, (text) => venueClosedNote(event, closures, text)!);
      item.append(note);
    }

    const calendar = document.createElement('button');
    calendar.type = 'button';
    calendar.className = 'place-event-calendar';
    say(calendar, (text) => text.addToCalendar);
    say(calendar, (text) => text.addToCalendarNamed(event.title), 'aria-label');
    calendar.addEventListener('click', () => {
      const file = eventCalendar(event, venue, placeUrl, new Date());
      const download = document.createElement('a');
      download.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
      download.download = event.place + '-' + event.start.slice(0, 10) + '.ics';
      download.click();
      setTimeout(() => URL.revokeObjectURL(download.href), 1000);
    });
    const actions = document.createElement('div');
    actions.className = 'place-event-actions';
    actions.append(calendar, createLinkControl({
      buttonText: (text) => text.copyEventLink,
      buttonLabel: (text) => text.copyEventLinkNamed(event.title),
      title: event.title,
      url: () => eventShareUrl(location, event.id),
      copyOnly: true,
    }));
    item.append(actions);
    list.append(item);
  }

  section.append(title, list);
  return section;
}
