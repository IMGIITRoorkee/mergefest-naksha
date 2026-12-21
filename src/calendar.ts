import type { CampusEvent } from './events.ts';

function utc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeText(value: string): string {
  return value.replace(/[\\,;]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

// RFC 5545 counts UTF-8 octets, including the space starting each continuation.
function fold(line: string): string {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

function eventEntry(event: CampusEvent, venue: string, placeUrl: string, now: Date): string[] {
  const start = utc(new Date(event.start));
  const description = [event.url, placeUrl].filter(Boolean).join('\n');
  return [
    'BEGIN:VEVENT',
    'UID:' + escapeText(JSON.stringify([event.place, start, event.title])) + '@naksha.iitr',
    'DTSTAMP:' + utc(now),
    'DTSTART:' + start,
    'DTEND:' + utc(new Date(event.end)),
    'SUMMARY:' + escapeText(event.title),
    'LOCATION:' + escapeText(venue),
    'DESCRIPTION:' + escapeText(description),
    'URL:' + (event.url ?? placeUrl),
    'END:VEVENT',
  ];
}

function calendarFile(content: string[]): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naksha//Campus Events//EN',
    ...content,
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}

/** One event, for "Add to calendar". */
export function eventCalendar(event: CampusEvent, venue: string, placeUrl: string, now: Date): string {
  return calendarFile(eventEntry(event, venue, placeUrl, now));
}

export interface FeedEvent {
  event: CampusEvent;
  venue: string;
  placeUrl: string;
}

// RFC 5545 wants at least one component in a calendar, so a feed with no events holds just the timezone.
const ROORKEE_TIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:Asia/Kolkata',
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0530',
  'TZOFFSETTO:+0530',
  'TZNAME:IST',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/** Every event in one calendar, for calendar apps to subscribe to. */
export function calendarFeed(events: FeedEvent[], now: Date): string {
  return calendarFile([
    'X-WR-CALNAME:IIT Roorkee events',
    // How often to look for changes. Apple Calendar reads the first, Outlook the second.
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
    ...(events.length === 0
      ? ROORKEE_TIMEZONE
      : events.flatMap(({ event, venue, placeUrl }) => eventEntry(event, venue, placeUrl, now))),
  ]);
}
