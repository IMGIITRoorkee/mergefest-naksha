import { CAMPUS_CENTER, distanceMeters, MAP_BOUNDS, type LngLat } from './campus.ts';
import { decodeDigipin, encodeDigipin, formatDigipin, parseDigipin } from './digipin.ts';
import type { Place } from './places.ts';
import type { Line } from './text.ts';
import { en } from './text-en.ts';

/**
 * A pin someone dropped. It sits at the centre of its DIGIPIN cell, so the
 * person who opens a shared link sees it exactly where the sharer did.
 */
export type DroppedPin = { code: string; point: LngLat; name?: string };

const PIN_HASH_PREFIX = '#pin=';

export const PIN_NAME_LENGTH = 60;

/** Whether a spot is inside the area this map shows. */
function isOnMap([lng, lat]: LngLat): boolean {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

/** The pin for a spot on the map, or undefined for a spot outside it. */
export function pinAt(point: LngLat): DroppedPin | undefined {
  if (!isOnMap(point)) return undefined;
  const code = encodeDigipin(point[1], point[0]);
  if (!code) return undefined;
  // The pin sits at its cell's centre, and that is what lookUpPin checks, so
  // check it here too: near the edge, the centre can be off the map.
  const pin = pinFromCode(code);
  return isOnMap(pin.point) ? pin : undefined;
}

function pinFromCode(code: string): DroppedPin {
  const { lat, lng } = decodeDigipin(code)!;
  return { code, point: [lng, lat] };
}

/**
 * A pin's name on one line and within the limit, or undefined when nothing readable is left.
 * Anyone can write a link, so this also drops the characters that reverse or hide text.
 */
export function cleanPinName(text: string): string | undefined {
  const line = text.replace(/[\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const name = [...line].slice(0, PIN_NAME_LENGTH).join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : undefined;
}

export function namePin({ code, point }: DroppedPin, text: string): DroppedPin {
  const name = cleanPinName(text);
  return name ? { code, point, name } : { code, point };
}

/** "#pin=CPM235JP5M", or "#pin=CPM235JP5M/Picnic%20spot" when the pin has a name. */
export function formatPinHash(pin: DroppedPin): string {
  return `${PIN_HASH_PREFIX}${pin.code}${pin.name ? `/${encodeURIComponent(pin.name)}` : ''}`;
}

export type PinLookup =
  | { pin: DroppedPin }
  | { error: Line };

/**
 * Reads a pin from a DIGIPIN, typed or from a link.
 * A code that isn't valid, or a spot outside this map, gives a message to show
 * instead, so a broken link never puts a pin in the wrong place.
 */
export function lookUpPin(input: string): PinLookup {
  const code = parseDigipin(input);
  if (!code) return { error: (text) => text.pinLinkBroken };
  const pin = pinFromCode(code);
  if (!isOnMap(pin.point)) {
    const away = distanceMeters(pin.point, CAMPUS_CENTER);
    return { error: (text) => text.pinOffMap(formatDigipin(code), describeDistance(away, text)) };
  }
  return { pin };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return '';
  }
}

/** The pin in a link's hash, or undefined when the hash isn't a pin's. A damaged name is left out. */
export function pinFromHash(hash: string): PinLookup | undefined {
  if (!hash.startsWith(PIN_HASH_PREFIX)) return undefined;
  // A DIGIPIN never contains "/", so the rest is the name, even if an app has unescaped it.
  const [code = '', ...name] = hash.slice(PIN_HASH_PREFIX.length).split('/');
  const found = lookUpPin(decode(code));
  return 'pin' in found ? { pin: namePin(found.pin, decode(name.join('/'))) } : found;
}

/** What a pin is starred under: its link without the name, so one spot is never saved twice. */
export function savedPinId({ code, point }: DroppedPin): string {
  return formatPinHash({ code, point }).slice(1);
}

/** The pin saved under an id, or undefined when it isn't a pin's or its spot isn't on this map. */
export function savedPin(id: string, name = ''): DroppedPin | undefined {
  const found = pinFromHash(`#${id}`);
  return found && 'pin' in found ? namePin(found.pin, name) : undefined;
}

/** What to call a pin where there's no room for its card. */
export function pinLabel({ code, name }: DroppedPin): string {
  return name ?? formatDigipin(code);
}

/** The link to a pin, keeping the path (e.g. PR previews) and query. */
export function pinShareUrl(
  location: Pick<Location, 'origin' | 'pathname' | 'search'>,
  pin: DroppedPin,
): string {
  return `${location.origin}${location.pathname}${location.search}${formatPinHash(pin)}`;
}

/** "40 m", "350 m", "1.2 km" or "12 km". */
export function describeDistance(meters: number, text = en): string {
  if (meters < 100) return text.meters(Math.round(meters / 5) * 5);
  if (meters < 1000) return text.meters(Math.round(meters / 10) * 10);
  return text.kilometers(meters < 10_000 ? (meters / 1000).toFixed(1) : String(Math.round(meters / 1000)));
}

/** "40 m from Lecture Hall Complex", or "At Main Building" when it's right there. */
export function describeNearestPlace(
  places: readonly Place[],
  point: LngLat,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  text = en,
): string | undefined {
  let nearest: Place | undefined;
  let nearestMeters = Number.POSITIVE_INFINITY;
  for (const place of places) {
    const meters = distanceMeters(point, place.geometry.coordinates);
    if (meters < nearestMeters) {
      nearest = place;
      nearestMeters = meters;
    }
  }
  if (!nearest) return undefined;
  const name = getPlaceName(nearest);
  return nearestMeters < 10 ? text.atPlace(name) : text.distanceFrom(describeDistance(nearestMeters, text), name);
}

/** "29.86490° N, 77.89650° E": five decimals is about a metre. */
export function formatCoordinates([lng, lat]: LngLat): string {
  return `${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E`;
}
