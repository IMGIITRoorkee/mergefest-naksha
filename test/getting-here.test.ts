import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REQUIRED_ROUTES,
  checkGettingHere,
  describeSource,
  formatDay,
  lastChecked,
  mapLink,
  type Fact,
  type GettingHere,
  type Route,
} from '../src/getting-here.ts';

const places = new Set(['main-gate', 'century-gate']);
const today = '2026-12-20';

// Made-up facts: these tests check the rules, not the real journey.
const asked = (text: string, day = '2026-12-20'): Fact => ({ text, source: { asked: day, who: 'made-up person' } });
const web = (text: string): Fact => ({ text, source: { url: 'https://www.example.org/page', checked: '2026-12-18' } });

function route(id: string, patch: Partial<Route> = {}): Route {
  return {
    id,
    title: `Made-up ${id}`,
    gate: 'main-gate',
    time: asked('Made-up time'),
    cost: web('Made-up cost'),
    gateAdvice: asked('Made-up gate'),
    tips: [asked('Made-up tip')],
    ...patch,
  };
}

const complete = (): GettingHere => ({ routes: REQUIRED_ROUTES.map((id) => route(id)) });
const errorsOf = (data: unknown) => checkGettingHere(data, places, today);

test('accepts a complete page', () => {
  assert.deepEqual(errorsOf(complete()), []);
});

test('asks for every route the issue lists', () => {
  const data = complete();
  data.routes = data.routes.filter((r) => r.id !== 'from-haridwar');
  assert.deepEqual(errorsOf(data), ['Missing the route "from-haridwar".']);
});

test('rejects a fact without a source', () => {
  const data = complete();
  data.routes[0] = route('roorkee-railway-station', { cost: { text: 'Made-up cost' } as Fact });
  const errors = errorsOf(data);
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /"source" must say where this comes from/);
});

test('a source is either a web page or a person, not both and not neither', () => {
  const both = { text: 'x', source: { url: 'https://example.org', checked: today, asked: today } };
  const neither = { text: 'x', source: {} };
  for (const fact of [both, neither]) {
    const data = complete();
    data.routes[0] = route('roorkee-railway-station', { time: fact as Fact });
    assert.match(errorsOf(data).join('\n'), /needs either "url" with "checked", or "asked"/);
  }
});

test('rejects bad links and impossible or future days', () => {
  const cases: [Fact, RegExp][] = [
    [{ text: 'x', source: { url: 'http://example.org', checked: today } }, /must be a link that starts with https/],
    [{ text: 'x', source: { url: 'https://example.org', checked: '2026-02-30' } }, /"checked" must be a real day/],
    [{ text: 'x', source: { asked: '2026-12-21' } }, /"asked" is in the future/],
    [{ text: 'x', source: { asked: '20 Dec 2026' } }, /"asked" must be a real day/],
  ];
  for (const [fact, message] of cases) {
    const data = complete();
    data.routes[0] = route('roorkee-railway-station', { time: fact });
    assert.match(errorsOf(data).join('\n'), message);
  }
});

test('rejects placeholders, so unfinished text cannot be merged', () => {
  const data = complete();
  data.routes[1] = route('roorkee-bus-stand', { tips: [asked('TODO ask the autos')] });
  assert.match(errorsOf(data).join('\n'), /still a placeholder/);
});

test('the gate must be a place on the map', () => {
  const data = complete();
  data.routes[2] = route('jolly-grant-airport', { gate: 'north-gate' });
  assert.match(errorsOf(data).join('\n'), /"gate" must be the id of a place/);
});

test('every route needs a tip, and ids can neither repeat nor have capitals', () => {
  const data = complete();
  data.routes.push(route('from-delhi'));
  data.routes[0] = route('roorkee-railway-station', { tips: [] });
  data.routes.push(route('Not-Valid'));
  const text = errorsOf(data).join('\n');
  assert.match(text, /"tips" needs at least one tip/);
  assert.match(text, /duplicate "id"/);
  assert.match(text, /lowercase words joined by hyphens/);
});

test('reports unknown properties, which are usually typos', () => {
  const data = complete() as unknown as { routes: Record<string, unknown>[]; lastChecked?: string };
  data.routes[0]!.price = '100';
  data.lastChecked = '2026-12-20';
  const text = errorsOf(data).join('\n');
  assert.match(text, /unknown property "price"/);
  assert.match(text, /Unknown property "lastChecked"/);
});

test('rejects a file that is not an object with routes', () => {
  assert.deepEqual(errorsOf([]), ['The file must be an object with a "routes" list.']);
  assert.deepEqual(errorsOf({}), ['The file must be an object with a "routes" list.']);
});

test('the last checked day is the newest source, however the facts are ordered', () => {
  const data = complete();
  data.routes[0] = route('roorkee-railway-station', { tips: [asked('a', '2026-12-05'), asked('b', '2026-12-19')] });
  assert.equal(lastChecked(data), '2026-12-20');
  data.routes = [route('x', { time: asked('t', '2026-11-30'), cost: asked('c', '2026-11-30'), gateAdvice: asked('g', '2026-12-01'), tips: [asked('a', '2026-12-02')] })];
  assert.equal(lastChecked(data), '2026-12-02');
  assert.equal(lastChecked({ routes: [] }), undefined);
});

test('formats days without a time zone', () => {
  assert.equal(formatDay('2026-12-20'), '20 Dec 2026');
  assert.equal(formatDay('2027-01-05'), '5 Jan 2027');
});

test('says where a fact comes from, in the wording the issue asks for', () => {
  assert.deepEqual(describeSource({ asked: '2026-12-20' }), { label: 'Checked by asking on 20 Dec 2026' });
  assert.equal(
    describeSource({ asked: '2026-12-20', who: 'an auto driver' }).label,
    'Checked by asking on 20 Dec 2026 (an auto driver)',
  );
  assert.deepEqual(describeSource({ url: 'https://www.example.org/a/b', checked: '2026-12-18' }), {
    label: 'Source: example.org, checked 18 Dec 2026',
    url: 'https://www.example.org/a/b',
  });
});

test('"Show on map" keeps a preview path and opens the gate', () => {
  assert.equal(mapLink('/mergefest-naksha/pr-7/', 'main-gate'), '/mergefest-naksha/pr-7/#main-gate');
  assert.equal(mapLink('/', 'century-gate'), '/#century-gate');
});
