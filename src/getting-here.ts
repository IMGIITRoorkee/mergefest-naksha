// The facts on the "Getting to IIT Roorkee" page live in data/getting-here.json.
// Every fact says where it comes from, so a visitor can tell how far to trust it.

/** Where a fact comes from: a web page, or a person asked on a given day. */
export type Source =
  | { url: string; checked: string }
  | { asked: string; who?: string };

export interface Fact {
  text: string;
  source: Source;
}

export interface Route {
  /** Used in the link to this section: getting-here.html#roorkee-railway-station */
  id: string;
  title: string;
  /** The id of the gate in data/places.geojson that "Show on map" opens. */
  gate: string;
  time: Fact;
  cost: Fact;
  /** Which gate to ask for, in words. */
  gateAdvice: Fact;
  /** Things only someone from campus would know. */
  tips: Fact[];
}

export interface GettingHere {
  routes: Route[];
}

/** The places the page has to cover, from the issue. */
export const REQUIRED_ROUTES = [
  'roorkee-railway-station',
  'roorkee-bus-stand',
  'jolly-grant-airport',
  'from-delhi',
  'from-haridwar',
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const ROUTE_KEYS = new Set(['id', 'title', 'gate', 'time', 'cost', 'gateAdvice', 'tips']);
const FACT_KEYS = new Set(['text', 'source']);
const PLACEHOLDER = /\b(todo|tbd|xxx|lorem)\b/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True for a real calendar day written as YYYY-MM-DD. */
export function isRealDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** "2026-12-20" -> "20 Dec 2026". Done by hand so the viewer's time zone can't change the day. */
export function formatDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** The day a source was looked up or asked. */
export function sourceDay(source: Source): string {
  return 'url' in source ? source.checked : source.asked;
}

/** What the page prints under a fact. */
export function describeSource(source: Source): { label: string; url?: string } {
  if ('url' in source) {
    const host = new URL(source.url).hostname.replace(/^www\./, '');
    return { label: `Source: ${host}, checked ${formatDay(source.checked)}`, url: source.url };
  }
  const who = source.who ? ` (${source.who})` : '';
  return { label: `Checked by asking on ${formatDay(source.asked)}${who}` };
}

/** The most recent day any fact was checked, or undefined when there are no facts. */
export function lastChecked(data: GettingHere): string | undefined {
  const days: string[] = [];
  for (const route of data.routes) {
    for (const fact of [route.time, route.cost, route.gateAdvice, ...route.tips]) {
      // A fact without a source is unfinished; the data check reports it.
      const day = fact.source ? sourceDay(fact.source) : undefined;
      if (isRealDay(day)) days.push(day);
    }
  }
  return days.sort().at(-1);
}

/** The link for "Show on map": the map opens on this gate. `base` keeps PR previews working. */
export function mapLink(base: string, gate: string): string {
  return `${base}#${encodeURIComponent(gate)}`;
}

function isHttpsLink(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function checkSource(where: string, value: unknown, today: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: "source" must say where this comes from.`);
    return;
  }
  const keys = Object.keys(value);
  const web = keys.includes('url');
  const asked = keys.includes('asked');
  if (web === asked) {
    errors.push(`${where}: "source" needs either "url" with "checked", or "asked" with an optional "who".`);
    return;
  }
  const allowed = web ? ['url', 'checked'] : ['asked', 'who'];
  for (const key of keys) {
    if (!allowed.includes(key)) errors.push(`${where}: unknown property "${key}" in "source".`);
  }
  if (web) {
    if (!isHttpsLink(value.url)) errors.push(`${where}: source "url" must be a link that starts with https://.`);
    if (!isRealDay(value.checked)) errors.push(`${where}: source "checked" must be a real day like "2026-12-20".`);
    else if (value.checked > today) errors.push(`${where}: source "checked" is in the future.`);
  } else {
    if (!isRealDay(value.asked)) errors.push(`${where}: source "asked" must be a real day like "2026-12-20".`);
    else if (value.asked > today) errors.push(`${where}: source "asked" is in the future.`);
    if (value.who !== undefined && (typeof value.who !== 'string' || value.who.trim() === '')) {
      errors.push(`${where}: source "who" must say who was asked, or be left out.`);
    }
  }
}

function checkFact(where: string, value: unknown, today: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must have "text" and "source".`);
    return;
  }
  for (const key of Object.keys(value)) {
    if (!FACT_KEYS.has(key)) errors.push(`${where}: unknown property "${key}".`);
  }
  if (typeof value.text !== 'string' || value.text.trim() === '') {
    errors.push(`${where}: "text" is missing.`);
  } else if (PLACEHOLDER.test(value.text)) {
    errors.push(`${where}: "text" is still a placeholder.`);
  }
  checkSource(where, value.source, today, errors);
}

/**
 * Checks data/getting-here.json. `placeIds` are the active places in data/places.geojson,
 * `today` is "YYYY-MM-DD" (passed in so tests don't depend on the clock).
 */
export function checkGettingHere(data: unknown, placeIds: ReadonlySet<string>, today: string): string[] {
  if (!isRecord(data) || !Array.isArray(data.routes)) {
    return ['The file must be an object with a "routes" list.'];
  }
  const errors: string[] = [];
  for (const key of Object.keys(data)) {
    if (key !== 'routes') errors.push(`Unknown property "${key}". The date it was last checked comes from the sources.`);
  }
  const seen = new Set<string>();
  data.routes.forEach((item: unknown, index: number) => {
    if (!isRecord(item)) {
      errors.push(`Route ${index + 1}: must be an object.`);
      return;
    }
    const where = typeof item.id === 'string' && item.id ? `Route "${item.id}"` : `Route ${index + 1}`;
    for (const key of Object.keys(item)) {
      if (!ROUTE_KEYS.has(key)) errors.push(`${where}: unknown property "${key}".`);
    }
    if (typeof item.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(item.id)) {
      errors.push(`${where}: "id" must be lowercase words joined by hyphens.`);
    } else if (seen.has(item.id)) {
      errors.push(`${where}: duplicate "id".`);
    } else {
      seen.add(item.id);
    }
    if (typeof item.title !== 'string' || item.title.trim() === '') errors.push(`${where}: "title" is missing.`);
    if (typeof item.gate !== 'string' || !placeIds.has(item.gate)) {
      errors.push(`${where}: "gate" must be the id of a place in data/places.geojson.`);
    }
    checkFact(`${where} "time"`, item.time, today, errors);
    checkFact(`${where} "cost"`, item.cost, today, errors);
    checkFact(`${where} "gateAdvice"`, item.gateAdvice, today, errors);
    if (!Array.isArray(item.tips) || item.tips.length === 0) {
      errors.push(`${where}: "tips" needs at least one tip from someone who knows the campus.`);
    } else {
      item.tips.forEach((tip: unknown, i: number) => checkFact(`${where} tip ${i + 1}`, tip, today, errors));
    }
  });
  for (const id of REQUIRED_ROUTES) {
    if (!seen.has(id)) errors.push(`Missing the route "${id}".`);
  }
  return errors;
}
