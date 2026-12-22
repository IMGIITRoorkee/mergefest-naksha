import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Place } from '../src/places.ts';
import { checkOsm } from '../scripts/check-osm.ts';
import { syncIssue } from '../scripts/osm-issue.ts';
import { distanceMetres } from '../scripts/osm-lookup.ts';
import type { OsmElement } from '../scripts/osm-place.ts';

const saved: OsmElement[] = ['node', 'way', 'relation'].flatMap(type =>
  JSON.parse(readFileSync(new URL(`./fixtures/osm-${type}.json`, import.meta.url), 'utf8')).elements,
);
const gate: Place = {
  type: 'Feature',
  properties: { id: 'gate', category: 'landmark', name: 'Century Gate', osm: 'node/2932791822' },
  geometry: { type: 'Point', coordinates: [77.8901867, 29.8686858] },
};

test('batches saved full responses into three lookups including shared member nodes', async () => {
  const requests: string[] = [];
  const places = [gate, gate, ...['way/408149338', 'relation/8255183'].map(osm =>
    ({ ...gate, properties: { ...gate.properties, osm } }))];
  const result = await checkOsm(places, {}, async (input, init) => {
    assert.match(new Headers(init?.headers).get('user-agent')!, /Naksha/);
    const url = new URL(String(input));
    const [type, values] = [...url.searchParams][0]!;
    requests.push(type);
    const ids = values.split(',').map(Number);
    assert.equal(new Set(ids).size, ids.length);
    return Response.json({ elements: saved.filter(e => e.type + 's' === type && ids.includes(e.id)) });
  });
  assert.deepEqual(requests, ['relations', 'ways', 'nodes']);
  assert.equal(result.findings.filter(s => s.includes('m from')).length, 2);
  assert.match(result.report, /James Thomsan Building/);
});

test('only the exact name pair at this ID is accepted, independently of distance', async () => {
  const key = gate.properties.osm!;
  const accepted = { [key]: { local: 'Century Gate', osm: 'Old Gate' } };
  const reply = (name?: string): typeof fetch => async () => Response.json({
    elements: [{ ...saved[0], tags: { name } }],
  });
  assert.deepEqual((await checkOsm([gate], accepted, reply('Old Gate'))).findings, []);
  assert.match((await checkOsm([gate], accepted, reply('New Gate'))).report, /New Gate/);
  assert.match((await checkOsm([gate], accepted, reply())).report, /no name/);
  const renamed = { ...gate, properties: { ...gate.properties, name: 'Gate' } };
  assert.equal((await checkOsm([renamed], accepted, reply('Old Gate'))).findings.length, 1);
  const moved = structuredClone(gate);
  moved.geometry.coordinates[1] += 0.001;
  assert.match((await checkOsm([moved], accepted, reply('Old Gate'))).report, /111.2 m/);
});

test('distinguishes deleted features from outages and incomplete responses', async () => {
  const deleted = await checkOsm([gate], {}, async () => Response.json({
    elements: [{ type: 'node', id: 2932791822, visible: false }],
  }));
  assert.match(deleted.report, /was deleted/);
  await assert.rejects(checkOsm([gate], {}, async () => new Response(null, { status: 503 })), /503/);
  await assert.rejects(checkOsm([gate], {}, async () => Response.json({ elements: [] })), /Incomplete/);
  await assert.rejects(checkOsm([gate], {}, async () => new Response('unavailable')), SyntaxError);
});

test('reports a listed building that was deleted, and nothing about the ones still there', async () => {
  const node = { type: 'node', id: 1, lon: 77.89, lat: 29.86 };
  const requested: string[] = [];
  const hostel = { ...gate, properties: { ...gate.properties, buildings: ['way/10', 'way/11'] } };
  const result = await checkOsm([hostel], {}, async input => {
    const [type, ids] = [...new URL(String(input)).searchParams][0]!;
    requested.push(...ids.split(',').map(id => `${type}/${id}`));
    return Response.json({ elements: type === 'ways'
      ? [{ type: 'way', id: 10, nodes: [1] }, { type: 'way', id: 11, visible: false }]
      : [node, saved.find(e => e.type === 'node' && e.id === 2932791822)] });
  });
  assert.ok(requested.includes('ways/10') && requested.includes('ways/11'));
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0]!, /A building of `Century Gate` .*way\/11.* was deleted/);
});

test('uses the nearest edge, stadium interior, split outer ring and courtyard', () => {
  const elements = new Map<string, OsmElement>();
  const points = [[-2,-2], [2,-2], [2,2], [-2,2], [-1,-1], [1,-1], [1,1], [-1,1]];
  points.forEach(([x, y], i) => elements.set('node/' + i, {
    type: 'node', id: i, lon: x! / 1000, lat: y! / 1000,
  }));
  const way = (id: number, nodes: number[]): OsmElement => ({ type: 'way', id, nodes });
  assert.equal(distanceMetres([0, 0], way(1, [0, 1, 2, 3, 0]), elements), 0);
  assert.equal(Math.round(distanceMetres([0, 0], way(1, [0, 1]), elements)), 222);
  elements.set('way/1', way(1, [0, 1, 2]));
  elements.set('way/2', way(2, [0, 3, 2]));
  elements.set('way/3', way(3, [4, 5, 6, 7, 4]));
  const relation: OsmElement = { type: 'relation', id: 4, members: [
    { type: 'way', ref: 1, role: 'outer' }, { type: 'way', ref: 2, role: 'outer' },
    { type: 'way', ref: 3, role: 'inner' },
  ] };
  assert.equal(distanceMetres([0.0015, 0], relation, elements), 0);
  assert.equal(Math.round(distanceMetres([0, 0], relation, elements)), 111);
});

test('creates once, updates, closes and reopens the same issue without touching other threads', async () => {
  const writes: string[] = [];
  const bot = { login: 'github-actions[bot]' };
  const issue = { number: 42, user: bot, state: 'open', body: '' };
  const request: typeof fetch = async (url, init) => {
    if (init?.method === 'GET') {
      assert.match(String(url), /state=all/);
      return Response.json([{ ...issue, number: 1, user: { login: 'someone' } }, issue]);
    }
    writes.push(init?.method + ' ' + new URL(String(url)).pathname);
    Object.assign(issue, JSON.parse(String(init?.body)));
    return Response.json(issue);
  };
  const run = (report = '') => syncIssue({ report, findings: report ? [report] : [] }, 'a/b', 'test', request);
  await run();
  await run('deleted');
  await run('moved');
  await run();
  assert.equal(issue.state, 'closed');
  await run();
  await run('renamed');
  assert.equal(issue.state, 'open');
  assert.deepEqual(writes, ['POST /repos/a/b/issues', ...Array(3).fill('PATCH /repos/a/b/issues/42')]);
});

test('skips unlinked places and splits large requests without losing IDs', async () => {
  const places = Array.from({ length: 501 }, (_, i) => ({
    ...gate, properties: { ...gate.properties, osm: 'node/' + (i + 1) },
  }));
  const sizes: number[] = [];
  const result = await checkOsm([...places, {
    ...gate, properties: { ...gate.properties, osm: undefined },
  }], {}, async input => {
    const ids = new URL(String(input)).searchParams.get('nodes')!.split(',');
    sizes.push(ids.length);
    return Response.json({ elements: ids.map(id => ({ ...saved[0], id: Number(id) })) });
  });
  assert.deepEqual(sizes, [500, 1]);
  assert.match(result.report, /501 of 502/);
  assert.deepEqual(result.findings, []);
});
