import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TILE_BOUNDS } from '../src/campus.ts';

const region = 'https://download.geofabrik.de/asia/india/central-zone/central-zone-latest.osm.pbf';
const strategy = 'smart';
const maxAge = 14 * 24 * 60 * 60 * 1000;

export function download(url: string, file: string) {
  execFileSync('curl', [
    '-fsSL', '--retry', '3', '--retry-all-errors', '--connect-timeout', '15', '--output', file, '--', url,
  ], { stdio: 'inherit' });
}

export function canUseExtract(status: number | null, event?: string) {
  // curl: proxy/host lookup, connection refused or timeout.
  return (event === undefined || event === 'pull_request' || event === 'push') &&
    (status === 5 || status === 6 || status === 7 || status === 28);
}

function checkDate(timestamp: string, now: number) {
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time) || new Date(time).toISOString().replace('.000Z', 'Z') !== timestamp ||
      time > now || now - time > maxAge) {
    throw new Error('Expected an OSM source date within the last 14 days');
  }
}

function checksum(campus: string) {
  return createHash('sha256').update(readFileSync(campus)).digest('hex');
}

export function verifyExtract(manifest: string, campus: string, now = Date.now()) {
  const data = JSON.parse(manifest);
  if (data?.source !== 'geofabrik' || data.strategy !== strategy) {
    throw new Error('Incompatible campus extract source or strategy');
  }
  checkDate(data.timestamp, now);
  const bounds = data.bounds;
  const [west, south, east, north] = TILE_BOUNDS;
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > west || bounds[1] > south || bounds[2] < east || bounds[3] < north) {
    throw new Error('Campus extract does not cover TILE_BOUNDS');
  }
  if (data.sha256 !== checksum(campus)) throw new Error('Campus extract checksum mismatch');
  return { ...data, source: 'fallback' };
}

export function prepareCampus(temp: string) {
  const input = process.env.OSM_PBF || join(temp, 'central-zone.osm.pbf');
  const campus = join(temp, 'campus.osm.pbf');
  if (!process.env.OSM_PBF) {
    try {
      download(process.env.OSM_REGION_URL || region, input);
    } catch (error) {
      const url = process.env.OSM_FALLBACK_URL;
      if (!url || !canUseExtract((error as { status: number }).status, process.env.GITHUB_EVENT_NAME)) throw error;
      console.warn('Could not connect to Geofabrik. Checking the last campus extract.');
      const manifest = join(temp, 'source.json');
      download(url + '/source.json', manifest);
      download(url + '/campus.osm.pbf', campus);
      return { campus, source: verifyExtract(readFileSync(manifest, 'utf8'), campus) };
    }
  }

  const timestamp = execFileSync('osmium', [
    'fileinfo', '-g', 'header.option.osmosis_replication_timestamp', input,
  ], { encoding: 'utf8' }).trim();
  if (!process.env.OSM_PBF) checkDate(timestamp, Date.now());
  execFileSync('osmium', [
    'extract', '-s', strategy, '-b', TILE_BOUNDS.join(','), input, '-o', campus,
  ], { stdio: 'inherit' });
  const source = {
    source: process.env.OSM_PBF ? 'local' : 'geofabrik',
    timestamp, bounds: TILE_BOUNDS, strategy, sha256: checksum(campus),
  };
  return { campus, source };
}
