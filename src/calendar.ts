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

export function eventCalendar(event: CampusEvent, venue: string, placeUrl: string, now: Date): string {
  const start = utc(new Date(event.start));
  const description = [event.url, placeUrl].filter(Boolean).join('\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naksha//Campus Events//EN',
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
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}
