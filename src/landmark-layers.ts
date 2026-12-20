// The 3D landmark models as map layers. The pieces are worked out ahead of time from the list in
// scripts/landmarks.ts by `npm run update-landmarks`, so the map only draws them.
//
// The listed buildings are always drawn: flat from their saved outlines, which are bundled, until
// the pieces arrive. The pieces are a separate file (about 50 kB) fetched at startup. Once the map
// has drawn them, the flat outlines stop at zoom 16 and the models take over from there. If the
// file never arrives, the flat outlines stay at every zoom, so a landmark never goes missing.
// Outlines and pieces share one source, so at zoom 16 both layers come from the same loaded tiles
// and no frame shows both or neither.
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import type {
  ExpressionSpecification, FillExtrusionLayerSpecification, FillLayerSpecification, GeoJSONSource,
  GeoJSONSourceSpecification, Map as MapLibreMap, MapEventType,
} from 'maplibre-gl';
import outlinesData from '../data/landmark-outlines.json' with { type: 'json' };

export type Piece = Feature<Polygon, { osm: string; base: number; height: number; tone: string }>;
type Footprint = Feature<Polygon | MultiPolygon, { osm: string; kind: 'footprint' }>;

export const LANDMARK_SOURCE = 'landmarks';
export const FOOTPRINT_LAYER = 'landmark-footprints';
export const MODEL_LAYER = 'landmarks';

/**
 * The ids of the layers that draw the landmarks, in style order: the flat outlines, then the 3D
 * models. For code that shows, hides or orders layers by id, such as a 2D/3D switch.
 */
export const LANDMARK_LAYER_IDS: readonly string[] = Object.freeze([FOOTPRINT_LAYER, MODEL_LAYER]);
export const MODEL_ZOOM = 16;
const MAX_HEIGHT = 60;

/** Global state holding the OSM id of the building whose popup is open, so its model can show it. */
export const SELECTED_BUILDING = 'selectedBuilding';

// `npm run update-landmarks` gives a `landmark` property to the outline of each listed building
// it worked out a model for.
const footprints: Footprint[] = (outlinesData as unknown as FeatureCollection<Polygon | MultiPolygon, { osm: string; landmark?: string }>)
  .features.filter((outline) => outline.properties.landmark)
  .map((outline) => ({ ...outline, properties: { osm: outline.properties.osm, kind: 'footprint' } }));

/**
 * The OSM ids of the buildings with a usable model: listed in scripts/landmarks.ts, with a saved
 * outline and with pieces. The landmark layers draw these at every zoom (flat until the models
 * load, or for good if they can't), so any other layer that draws buildings must leave them out
 * with `NOT_MODELLED`. A listed building without a model isn't here and stays a plain building.
 */
export const LANDMARK_OSM_IDS: readonly string[] = Object.freeze(footprints.map((footprint) => footprint.properties.osm));

/**
 * Keeps a modelled building out of a layer that draws plain buildings, at every zoom. It has no
 * zoom in it on purpose: MapLibre works out a filter's zoom per tile in whole zooms, so it could
 * disagree with the model layer's minzoom for a moment and draw both.
 */
export const NOT_MODELLED: ExpressionSpecification = ['!', ['in', ['get', 'osm'], ['literal', LANDMARK_OSM_IDS]]];

// Each tone's colour in light and dark mode. Dark tones are a little lighter than dark buildings.
// Seen from straight above, MapLibre draws a roof a little lighter than its colour, so light-mode
// white is darker than it looks: its roof comes out the plain building grey, not the ground's cream.
const TONES: Record<string, [string, string]> = {
  white: ['#d7d2ca', '#64717e'],
  pink: ['#e6cbbd', '#77626a'],
  grey: ['#a6aeb5', '#4f5d6b'],
  sandstone: ['#dcc7a0', '#7a6b56'],
  'red-sandstone': ['#a85d4d', '#6f4440'],
  terracotta: ['#c06c4b', '#8a503d'],
  green: ['#82a77c', '#4a7458'],
  glass: ['#a3c3d1', '#46647a'],
};
const SELECTED: [string, string] = ['#6f93ad', '#5ba4cf']; // tints of the building highlight's colours

/** The source starts with the flat outlines only; `showLandmarkModels` adds the pieces. */
export function landmarkSource(): GeoJSONSourceSpecification {
  return { type: 'geojson', data: landmarkData([]) };
}

function landmarkData(pieces: Piece[]): FeatureCollection {
  return { type: 'FeatureCollection', features: [...footprints, ...pieces] };
}

/**
 * The listed buildings drawn flat, with the same paint as the plain buildings. At every zoom until
 * the models are drawn; then only below zoom 16.
 */
export function landmarkFootprints(paint: FillLayerSpecification['paint']): FillLayerSpecification {
  return {
    id: FOOTPRINT_LAYER, type: 'fill', source: LANDMARK_SOURCE,
    filter: ['==', ['get', 'kind'], 'footprint'],
    paint,
  };
}

/** The models from zoom 16. `color` picks the light or dark value. */
export function landmarkModels(color: (day: string, night: string) => string): FillExtrusionLayerSpecification {
  const tones = Object.entries(TONES).flatMap(([tone, [day, night]]) => [tone, color(day, night)]);
  return {
    id: MODEL_LAYER, type: 'fill-extrusion', source: LANDMARK_SOURCE, minzoom: MODEL_ZOOM,
    filter: ['has', 'tone'],
    paint: {
      'fill-extrusion-color': ['case',
        ['==', ['get', 'osm'], ['global-state', SELECTED_BUILDING]], color(...SELECTED),
        ['match', ['get', 'tone'], ...tones, color(...TONES.white!)] as unknown as ExpressionSpecification],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-opacity': 1, // see-through pieces would show the ones behind them
    },
  };
}

/**
 * Checks the fetched models file and returns its pieces. Throws if any piece is broken, or if a
 * listed building has no pieces, which would leave a hole in the map from zoom 16.
 */
export function parseLandmarkModels(data: unknown): Piece[] {
  const collection = data as Partial<FeatureCollection> | null;
  if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    throw new Error('it is not a GeoJSON FeatureCollection');
  }
  const pieces = collection.features as Piece[];
  pieces.forEach((piece, i) => {
    const { osm, base, height, tone } = piece?.properties ?? {};
    const problem =
      piece?.type !== 'Feature' || piece.geometry?.type !== 'Polygon' || !isPolygon(piece.geometry.coordinates) ? 'is not a polygon'
        : !LANDMARK_OSM_IDS.includes(osm!) ? `belongs to ${String(osm)}, which is not a listed landmark`
        : !(Number.isFinite(base) && Number.isFinite(height) && base! >= 0 && base! < height! && height! <= MAX_HEIGHT) ? 'has a bad height'
        : !(typeof tone === 'string' && Object.hasOwn(TONES, tone)) ? `has an unknown tone ${String(tone)}`
        : undefined;
    if (problem) throw new Error(`piece ${i} ${problem}`);
  });
  const missing = LANDMARK_OSM_IDS.filter((osm) => !pieces.some((piece) => piece.properties.osm === osm));
  if (missing.length) throw new Error(`it has no pieces for ${missing.join(', ')}`);
  return pieces;
}

function isPolygon(rings: unknown): boolean {
  const isPosition = (p: unknown) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite);
  return Array.isArray(rings) && rings.length > 0
    && rings.every((ring: Position[]) => Array.isArray(ring) && ring.length >= 4 && ring.every(isPosition));
}

/**
 * Fetches the models file. Resolves to undefined, after a warning, if it can't be fetched or isn't
 * right: the flat outlines then stay at every zoom.
 */
export async function fetchLandmarkModels(url: string, request: typeof fetch = fetch): Promise<Piece[] | undefined> {
  try {
    const response = await request(url);
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    return parseLandmarkModels(await response.json());
  } catch (error) {
    console.warn(`The 3D landmarks are drawn flat: ${url} could not be loaded, as ${(error as Error).message}.`);
    return undefined;
  }
}

/**
 * Adds the pieces to the map's style, then, once the map has drawn them, limits the flat outlines
 * to below zoom 16. Call it again after the style is replaced. Resolves to whether the models show.
 */
export async function showLandmarkModels(map: MapLibreMap, pieces: Piece[]): Promise<boolean> {
  const source = map.getSource<GeoJSONSource>(LANDMARK_SOURCE);
  if (!source) return false;
  let failed = false;
  const onError = (event: MapEventType['error']) => {
    if ((event as { sourceId?: string }).sourceId === LANDMARK_SOURCE) failed = true;
  };
  map.on('error', onError);
  try {
    // setData resolves once the tiles are reloading. They keep drawing the outlines meanwhile, and
    // the next idle comes after the reloaded tiles, models included, have been drawn.
    await source.setData(landmarkData(pieces));
    await new Promise<void>((resolve) => map.once('idle', () => resolve()));
  } finally {
    map.off('error', onError);
  }
  // A style replaced in the meantime starts again from the outlines; its style.load handler calls this again.
  if (failed || map.getSource(LANDMARK_SOURCE) !== source || !map.getLayer(FOOTPRINT_LAYER)) return false;
  map.setLayerZoomRange(FOOTPRINT_LAYER, 0, MODEL_ZOOM);
  return true;
}
