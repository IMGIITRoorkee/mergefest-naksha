import { readFileSync } from 'node:fs';
import type { Place, PlaceCollection } from '../src/places.ts';
import { parseOsmRef } from './osm-place.ts';
import { distanceMetres, lookup } from './osm-lookup.ts';
import { syncIssue } from './osm-issue.ts';

type AcceptedNames = Record<string, { local: string; osm: string | null }>;
const MAX_DISTANCE = 30;

// Keep untrusted names inside inline code, even if they contain Markdown.
function quote(name: string) {
  return '`' + name.replace(/[\r\n]/g, ' ').replaceAll('`', 'ˋ') + '`';
}

export async function checkOsm(places: Place[], accepted: AcceptedNames, request = fetch) {
  const targets = places.flatMap(({ properties, geometry }) => properties.osm
    ? [{ ref: parseOsmRef(properties.osm), name: properties.name, point: geometry.coordinates }]
    : []);
  // The place's own feature is checked above, so leave it out here.
  const buildings = places.flatMap(({ properties: { name, osm, buildings = [] } }) =>
    buildings.filter(building => building !== osm).map(building => ({ ref: parseOsmRef(building), name })));
  const { elements, requests } = await lookup([...targets, ...buildings].map(t => t.ref), request);
  const findings: string[] = [];
  let known = 0;
  for (const { ref, name, point } of targets) {
    const key = ref.canonical;
    const el = elements.get(key);
    const link = `${quote(name)} ([${key}](https://www.openstreetmap.org/${key}))`;
    if (el === null) {
      findings.push(`- ${link} was deleted.`);
      continue;
    }
    if (!el) throw new Error(`Missing OSM response for ${key}`);
    const distance = distanceMetres(point, el, elements);
    if (distance > MAX_DISTANCE) {
      findings.push(`- ${link} is ${distance.toFixed(1)} m from the feature.`);
    }
    const remote = el.tags?.name ?? null;
    if (name === remote) continue;
    if (accepted[key]?.local === name && accepted[key]?.osm === remote) {
      known++;
    } else {
      findings.push(`- ${link} has a different name on OSM: ${remote === null ? 'no name' : quote(remote)}.`);
    }
  }
  for (const { ref: { canonical: key }, name } of buildings) {
    if (elements.get(key) === null) {
      findings.push(`- A building of ${quote(name)} ([${key}](https://www.openstreetmap.org/${key})) was deleted.`);
    }
  }
  const report = [
    '## Naksha OpenStreetMap check · ' + new Date().toISOString().slice(0, 10),
    '',
    `Checked ${targets.length} of ${places.length} places in ${requests} requests. ${known} accepted name differences. Distance limit: ${MAX_DISTANCE} m.`,
    '',
    ...(findings.length ? findings : ['No discrepancies to review.']),
    '',
    'Source: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).',
  ].join('\n');
  return { report, findings };
}

if (import.meta.main) {
  const places: PlaceCollection = JSON.parse(readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8'));
  const names: AcceptedNames = JSON.parse(readFileSync(new URL('../data/osm-names.json', import.meta.url), 'utf8'));
  const result = await checkOsm(places.features, names);
  console.log(result.report);
  if (process.argv.includes('--update-issue')) {
    await syncIssue(result, process.env.GITHUB_REPOSITORY, process.env.GITHUB_TOKEN);
  }
}
