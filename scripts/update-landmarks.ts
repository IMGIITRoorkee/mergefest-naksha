// Saves the OpenStreetMap outlines of the landmarks in scripts/landmarks.ts, then works out their
// 3D pieces from those outlines:
//
//   npm run update-landmarks               fetch the outlines again, then work out the pieces
//   npm run update-landmarks -- --offline  only work out the pieces, from the saved outlines
//
// Both files are saved in data/, so the map loads ready-made pieces and does no geometry itself.
// The map bundles the outlines, to draw the listed buildings flat at once, and fetches the pieces
// as a separate file. The outline of each listed building that got a model carries a `landmark`
// property with its name in the list; the map hides the plain building for exactly those. Other
// outlines, such as a building:part, are only used for working out the pieces.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import type { LngLat } from '../src/campus.ts';
import { buildModels, type Landmark } from './landmark-shapes.ts';
import { LANDMARKS } from './landmarks.ts';
import { lookup } from './osm-lookup.ts';
import { isInsidePolygon, parseOsmRef, stitchWays, type OsmElement } from './osm-place.ts';

export const OUTLINES_FILE = new URL('../data/landmark-outlines.json', import.meta.url);
export const MODELS_FILE = new URL('../data/landmark-models.json', import.meta.url);

// Tags kept with each outline, so a reviewer can see what OpenStreetMap says about the roof.
const KEPT_TAGS = ['name', 'building', 'building:part', 'building:levels', 'roof:shape', 'roof:colour'];

type Outline = Feature<Polygon | MultiPolygon, Record<string, string>>;

// Every outline the list needs: each building and each OSM part, in list order, without repeats.
export function outlineRefs(landmarks: Landmark[]): string[] {
  const refs = landmarks.flatMap((landmark) => [landmark.osm, ...landmark.parts.flatMap((part) => osmRefsIn(part.area))]);
  return [...new Set(refs)];
}

function osmRefsIn(area: Landmark['parts'][number]['area']): string[] {
  if (area.kind === 'osm') return [area.osm];
  if (area.kind === 'tier') return osmRefsIn(area.area);
  if (area.kind === 'within') return [...osmRefsIn(area.area), ...osmRefsIn(area.inside)];
  return [];
}

// Fetches the outlines with the OSM API, in the same batches as `npm run check-osm`.
export async function fetchOutlines(refs: string[], request = fetch): Promise<FeatureCollection<Polygon | MultiPolygon>> {
  const { elements } = await lookup(refs.map(parseOsmRef), request);
  return { type: 'FeatureCollection', features: refs.map((ref) => outlineFrom(ref, elements)) };
}

// One outline: a closed way, or a multipolygon relation's outer rings with their holes.
export function outlineFrom(ref: string, elements: Map<string, OsmElement | null>): Outline {
  const element = elements.get(ref);
  if (!element) throw new Error(`${ref} is not in OpenStreetMap any more`);
  const node = (id: number): LngLat => {
    const found = elements.get(`node/${id}`);
    if (found?.type !== 'node') throw new Error(`${ref} uses node/${id}, which is missing`);
    return [found.lon, found.lat];
  };
  let polygons: Position[][][];
  if (element.type === 'way') {
    if (element.nodes.length < 4 || element.nodes[0] !== element.nodes.at(-1)) throw new Error(`${ref} is not closed`);
    polygons = [[element.nodes.map(node)]];
  } else if (element.type === 'relation') {
    polygons = relationPolygons(ref, element.members ?? [], elements, node);
  } else {
    throw new Error(`${ref} is a point, not an outline`);
  }
  const properties: Record<string, string> = { osm: ref };
  for (const key of KEPT_TAGS) if (element.tags?.[key]) properties[key] = element.tags[key];
  const geometry: Polygon | MultiPolygon = polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0]! }
    : { type: 'MultiPolygon', coordinates: polygons };
  return { type: 'Feature', properties, geometry };
}

// Joins a relation's outer and inner ways into rings, and puts each hole in the outer ring around it.
function relationPolygons(
  ref: string,
  members: { type: string; ref: number; role: string }[],
  elements: Map<string, OsmElement | null>,
  node: (id: number) => LngLat,
): Position[][][] {
  const rings = (role: string) => {
    const ways = members.filter((member) => member.type === 'way' && member.role === role).map((member) => {
      const way = elements.get(`way/${member.ref}`);
      if (way?.type !== 'way') throw new Error(`${ref} uses way/${member.ref}, which is missing`);
      return way.nodes;
    });
    const nodes = new Map(ways.flat().map((id) => [id, node(id)]));
    const { closed, open } = stitchWays(ways, nodes);
    if (open.length) throw new Error(`${ref} has ${role} ways that don't join into closed rings`);
    return closed;
  };
  const polygons = rings('outer').map((outer) => [outward(outer, true)]);
  for (const inner of rings('inner')) {
    const around = polygons.find(([outer]) => isInsidePolygon(inner[0]!, [outer as LngLat[]], []));
    if (!around) throw new Error(`${ref} has a hole outside all its outer rings`);
    around.push(outward(inner, false));
  }
  return polygons;
}

// GeoJSON winds outer rings anticlockwise and holes clockwise.
function outward(ring: Position[], anticlockwise: boolean): Position[] {
  let twice = 0;
  for (let i = 0; i + 1 < ring.length; i++) twice += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
  return (twice > 0) === anticlockwise ? ring : [...ring].reverse();
}

// Marks the outlines of the listed buildings that have pieces with their names, and clears the mark
// from any other. Run on every update, so a building taken off the list, or left without a model,
// stops being hidden on the map.
export function markLandmarks(
  outlines: FeatureCollection, landmarks: Landmark[], pieces: { properties: { osm: string } }[],
): FeatureCollection {
  const modelled = new Set(pieces.map((piece) => piece.properties.osm));
  const names = new Map(landmarks.filter((landmark) => modelled.has(landmark.osm)).map((landmark) => [landmark.osm, landmark.name]));
  return {
    type: 'FeatureCollection',
    features: outlines.features.map(({ properties, ...feature }) => {
      const { landmark: _, ...rest } = properties ?? {};
      const name = names.get(rest.osm);
      return { ...feature, properties: name ? { ...rest, landmark: name } : rest };
    }),
  };
}

// One feature per line, like data/places.geojson, so diffs show which outline or piece changed.
export function geojsonText(collection: FeatureCollection): string {
  const lines = collection.features.map((feature) => `  ${JSON.stringify(feature)}`);
  return `{"type": "FeatureCollection", "features": [\n${lines.join(',\n')}\n]}\n`;
}

export function readOutlines(): FeatureCollection {
  return JSON.parse(readFileSync(OUTLINES_FILE, 'utf8')) as FeatureCollection;
}

if (import.meta.main) {
  const offline = process.argv.includes('--offline');
  const fetched = offline ? readOutlines() : await fetchOutlines(outlineRefs(LANDMARKS));
  const { pieces, warnings } = buildModels(LANDMARKS, fetched);
  const outlines = markLandmarks(fetched, LANDMARKS, pieces);
  writeFileSync(OUTLINES_FILE, geojsonText(outlines));
  console.log(`Saved ${outlines.features.length} outlines${offline ? '' : ' from OpenStreetMap'} in data/landmark-outlines.json.`);
  writeFileSync(MODELS_FILE, geojsonText({ type: 'FeatureCollection', features: pieces }));
  for (const landmark of LANDMARKS) {
    const count = pieces.filter((piece) => piece.properties.osm === landmark.osm).length;
    console.log(`${landmark.name}: ${count} pieces`);
  }
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  console.log('Saved the pieces in data/landmark-models.json.');
}
