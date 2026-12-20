import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { tilePaths } from './map-data.ts';

const minimum = { building: 4000, namedBuildings: 50, gate: 30, path: 60, road: 1000, landcover: 45, poi: 60 };

export function checkDimensions(properties: Record<string, unknown>, path: string) {
  const { render_height: top, render_base: base } = properties;
  if (typeof top !== 'number' || !Number.isFinite(top) || typeof base !== 'number'
    || !Number.isFinite(base) || base < 0 || base >= top) {
    throw new Error(`Invalid building dimensions for ${properties.osm} in ${path}`);
  }
  for (const key of ['height', 'min_height', 'building:levels', 'building:min_level']) {
    const value = properties[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      throw new Error(`Invalid ${key} for ${properties.osm} in ${path}`);
    }
  }
}

export function checkMap(directory: string) {
  let tiles = 0;
  const zooms = new Map<string, Map<string, Set<string>>>();
  for (const path of tilePaths()) {
    const zoom = path.split('/')[0]!;
    const layers = zooms.get(zoom) ?? new Map<string, Set<string>>();
    zooms.set(zoom, layers);
    const data = readFileSync(join(directory, path));
    tiles++;
    const tile = new VectorTile(new PbfReader(data));
    for (const [name, layer] of Object.entries(tile.layers)) {
      const ids = layers.get(name) ?? new Set<string>();
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (!feature.loadGeometry().length) throw new Error(`Empty geometry in ${path}`);
        const { osm, name: label } = feature.properties;
        if (typeof osm !== 'string') throw new Error(`Missing OSM reference in ${path}`);
        ids.add(osm);
        if (name === 'building') checkDimensions(feature.properties, path);
        if (name === 'building' && label) {
          const named = layers.get('namedBuildings') ?? new Set<string>();
          named.add(osm);
          layers.set('namedBuildings', named);
        }
      }
      layers.set(name, ids);
    }
  }
  for (const [zoom, layers] of zooms) {
    for (const [name, min] of Object.entries(minimum)) {
      const count = layers.get(name)?.size ?? 0;
      if (count < min) throw new Error(`Zoom ${zoom}: expected at least ${min} ${name}, got ${count}`);
    }
    for (const ref of ['relation/8255183', 'way/289730185', 'way/309750616']) {
      if (!layers.get('building')?.has(ref)) throw new Error(`Missing campus building: ${ref}`);
    }
    if (!layers.get('landcover')?.has('way/1110093487')) throw new Error('Missing Institute Hospital grounds');
    if (!layers.get('gate')?.has('node/2932791822')) throw new Error('Missing Century Gate');
    console.log(zoom, Object.fromEntries([...layers].map(([name, refs]) => [name, refs.size])));
  }
  for (const file of ['OFL.txt', 'Noto Sans Medium/0-255.pbf']) {
    const size = statSync(join(directory, 'fonts', file)).size;
    if (!size) throw new Error(`Missing font data: ${file}`);
  }
  const bytes = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
  if (bytes > 10_000_000) throw new Error('Basemap exceeds 10 MB');
  console.log({ tiles, bytes });
}

if (import.meta.main) checkMap('public/map');
