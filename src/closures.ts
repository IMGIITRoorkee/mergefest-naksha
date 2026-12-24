import { campusSegmentParts, distanceToCampusBoundary, type LngLat } from './campus.ts';
import { byTime, formatDay, formatEventTime, formatTime, isHttpsLink, isRealDateTime, istDay, istMidnight, type CampusEvent } from './events.ts';
import type { Place } from './places.ts';

type Notice = Omit<CampusEvent, 'id' | 'place'> & { reason: string };
export type RoadClosure = Notice & { line: LngLat[]; place?: never };
export type Closure = RoadClosure | (Notice & { place: string; line?: never });

const KNOWN_PROPERTIES = new Set(['title', 'place', 'line', 'start', 'end', 'reason', 'url']);

// Allow one millimetre of rounding error for points exactly on the boundary.
const boundaryTolerance = 0.001;

function checkLine(line: unknown): string | undefined {
  if (!Array.isArray(line) || line.length < 2) return 'expected at least two points';
  let previous: LngLat | undefined;
  for (const [i, point] of line.entries()) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)
      || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
      return `point ${i + 1} must be a [longitude, latitude] pair`;
    }
    const current: LngLat = [point[0], point[1]];
    if (distanceToCampusBoundary(current) > boundaryTolerance) return `point ${i + 1} is outside campus`;
    if (previous) {
      if (previous[0] === current[0] && previous[1] === current[1]) return `point ${i + 1} repeats the previous point`;
      for (const { midpoint } of campusSegmentParts(previous, current)) {
        if (distanceToCampusBoundary(midpoint) > boundaryTolerance) return `segment ${i} leaves campus`;
      }
    }
    previous = current;
  }
}

/**
 * Checks parsed closures.json and returns one message per problem.
 * An empty list means the data is fine.
 */
export function checkClosures(data: unknown, placeIds: ReadonlySet<string>): string[] {
  if (!Array.isArray(data)) return ['The file must be a list of closures. Use [] for no closures.'];
  const errors: string[] = [];
  data.forEach((item: unknown, index: number) => {
    const where = `Closure ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      errors.push(`${where}: must be an object with a title, place or line, start, end and reason.`);
      return;
    }
    const closure = item as Record<string, unknown>;
    for (const key of Object.keys(closure)) {
      if (!KNOWN_PROPERTIES.has(key)) errors.push(`${where}: unknown property "${key}".`);
    }
    for (const key of ['title', 'reason']) {
      const value = closure[key];
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${where}: "${key}" is missing.`);
    }
    if (Object.hasOwn(closure, 'place') === Object.hasOwn(closure, 'line')) {
      errors.push(`${where}: specify exactly one of "place" or "line".`);
    } else if ('line' in closure) {
      const error = checkLine(closure.line);
      if (error) errors.push(`${where}: "line" ${error}.`);
    } else if (typeof closure.place !== 'string' || !placeIds.has(closure.place)) {
      errors.push(`${where}: "place" must be the id of a place in data/places.geojson.`);
    }
    for (const key of ['start', 'end']) {
      if (!isRealDateTime(closure[key])) {
        errors.push(`${where}: "${key}" must be a real date and time with its offset, like "2026-12-20T18:00+05:30".`);
      }
    }
    if (isRealDateTime(closure.start) && isRealDateTime(closure.end) && Date.parse(closure.end) <= Date.parse(closure.start)) {
      errors.push(`${where}: "end" must be after "start".`);
    }
    if (closure.url !== undefined && !isHttpsLink(closure.url)) {
      errors.push(`${where}: "url" must be a link that starts with https://.`);
    }
  });
  return errors;
}

/** "6:00 pm" on the day shown, or "Mon, 21 Dec, 6:00 pm" on another day. */
function timeOnDay(iso: string, day: string): string {
  return istDay(Date.parse(iso)) === day ? formatTime(iso) : `${formatDay(istDay(Date.parse(iso)))}, ${formatTime(iso)}`;
}

/** "Closed until 6:00 pm", "Closed from 6:00 pm" before it starts, or the whole time when previewing another day (`now` null). */
export function closedNote(closure: Closure, now: number | null): string {
  if (now === null) return `Closed ${formatEventTime(closure)}`;
  const today = istDay(now);
  return Date.parse(closure.start) > now ? `Closed from ${timeOnDay(closure.start, today)}` : `Closed until ${timeOnDay(closure.end, today)}`;
}

/** The heading of the list, which says which day it shows. */
export function closedHeading(previewDay: string | null): string {
  return previewDay ? `Closed ${formatDay(previewDay)}` : 'Closed today';
}

/** Unlike an evening event, a closure after midnight affects both days. */
export function closuresOnDay(closures: Closure[], day: string): Closure[] {
  const start = istMidnight(day);
  return closures.filter(c => Date.parse(c.start) < start + 86_400_000 && Date.parse(c.end) > start).sort(byTime);
}

export function closureRows(closures: Closure[], places: Place[], now: number | null, openRoad?: (road: RoadClosure) => void) {
  const names = new Map(places.map((place) => [place.properties.id, place.properties.name]));
  return closures.map((closure) => ({
    title: closure.title,
    url: closure.url,
    time: closedNote(closure, now),
    placeId: closure.place,
    placeName: closure.line ? closure.reason : names.get(closure.place),
    choose: closure.line && openRoad ? () => openRoad(closure) : undefined,
    onNow: false,
  }));
}

/** Whether one of these closures is on at this time, so the place is closed. */
export function isClosedAt(closures: Closure[], now: number): boolean {
  return closures.some((closure) => Date.parse(closure.start) <= now && now < Date.parse(closure.end));
}

/** What the list of closures says: see `ListText` in today-list.ts. */
export const closedText = { label: 'Closed', heading: closedHeading, rows: closureRows, onDay: closuresOnDay };
