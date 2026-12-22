import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FeatureCollection } from 'geojson';
import type { PlaceCollection } from '../src/places.ts';
import { TILE_BOUNDS } from '../src/campus.ts';
import { classifyBuildings, summarize } from './classify-buildings.ts';
import { buildingIndex, tilePaths, toTileFeatures } from './map-data.ts';
import { fontRanges, mapInputs } from './map-inputs.ts';
import { mapSearchIndex } from './map-search.ts';
import { checkMap } from './check-map.ts';
import { sportsMarkings } from './sports-fields.ts';
import { campusSvg } from './campus-svg.ts';

const region = 'https://download.geofabrik.de/asia/india/central-zone/central-zone-latest.osm.pbf';
const fonts = 'https://raw.githubusercontent.com/protomaps/basemaps-assets/028c18f713baecad011301ff7a69acc39bcc2ae7/fonts';
const temp = mkdtempSync(join(tmpdir(), 'naksha-'));
const stage = mkdtempSync('node_modules/.basemap-');
const output = join(temp, 'map');

function download(url: string, file: string) {
  execFileSync('curl', ['-fsSL', '--retry', '3', '--retry-all-errors', '--output', file, url], { stdio: 'inherit' });
}

try {
  const input = process.env.OSM_PBF || join(temp, 'central-zone.osm.pbf');
  if (!process.env.OSM_PBF) download(region, input);
  const campus = join(temp, 'campus.osm.pbf');
  const geojson = join(temp, 'campus.geojson');
  const bounds = TILE_BOUNDS.join(',');
  execFileSync('osmium', ['extract', '-s', 'smart', '-b', bounds, input, '-o', campus], { stdio: 'inherit' });
  execFileSync('osmium', ['export', '-a', 'type,id', campus, '-o', geojson], { stdio: 'inherit' });
  const data: FeatureCollection = JSON.parse(readFileSync(geojson, 'utf8'));
  const places: PlaceCollection = JSON.parse(readFileSync('data/places.geojson', 'utf8'));
  const uses = classifyBuildings(data.features, places.features);
  console.log('Buildings by the rule that decided their use:');
  console.table(summarize(uses));
  const features = toTileFeatures(data.features, uses);
  const buildings = buildingIndex(features);
  const search = mapSearchIndex(features, buildings);
  const overview = campusSvg(features);
  const { markings, skipped } = sportsMarkings(data.features);
  for (const { osm, what, reason } of skipped) console.warn(`Left plain: ${osm} (${what}): ${reason}`);
  writeFileSync(geojson, JSON.stringify({ type: 'FeatureCollection', features: [...features, ...markings] }));

  execFileSync('tippecanoe', [
    '-q', '-Z14', '-z17', '-r1', '--no-tile-compression', '--no-tiny-polygon-reduction',
    '--clip-bounding-box=' + bounds, '-e', output, geojson,
  ], { stdio: 'inherit' });
  rmSync(join(output, 'metadata.json'));
  writeFileSync(join(output, 'map-search.json'), JSON.stringify(search));
  writeFileSync(join(output, 'buildings.json'), JSON.stringify(buildings));
  writeFileSync(join(output, 'campus.svg'), overview);
  writeFileSync(join(output, 'inputs.sha256'), mapInputs(places.features) + '\n');
  for (const path of tilePaths()) {
    const file = join(output, path);
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, '');
    }
  }

  const ranges = fontRanges([...features, ...places.features].map(({ properties }) =>
    'name' in properties ? properties.name ?? '' : '',
  ));
  const face = 'Noto Sans Medium';
  const directory = join(output, 'fonts', face);
  mkdirSync(directory, { recursive: true });
  for (const start of ranges) {
    const file = `${start}-${start + 255}.pbf`;
    download(`${fonts}/${encodeURIComponent(face)}/${file}`, join(directory, file));
  }
  download(fonts + '/OFL.txt', join(output, 'fonts/OFL.txt'));
  checkMap(output);
  mkdirSync('public', { recursive: true });
  const next = join(stage, 'map');
  cpSync(output, next, { recursive: true });
  const previous = join(stage, 'previous');
  if (existsSync('public/map')) renameSync('public/map', previous);
  try {
    renameSync(next, 'public/map');
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, 'public/map');
    throw error;
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
  rmSync(stage, { recursive: true, force: true });
}
