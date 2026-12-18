import type { Position } from 'geojson';
import { CAMPUS_BOUNDARY } from '../src/campus.ts';
import { campusHeight, campusWidth, projectCampusPoint } from '../src/campus-projection.ts';
import type { toTileFeature } from './map-data.ts';

type MapFeature = NonNullable<ReturnType<typeof toTileFeature>>;

function trace(points: Position[], closed: boolean): string {
  const coords = points.map(p => projectCampusPoint(p[0]!, p[1]!));
  // The tile extract extends well beyond campus. Keep crossings even when
  // both endpoints are outside and let the SVG viewport clip them.
  if (coords.every(([x]) => x < 0) || coords.every(([x]) => x > campusWidth) ||
      coords.every(([, y]) => y < 0) || coords.every(([, y]) => y > campusHeight)) return '';

  const vertices: string[] = [];
  for (const [x, y] of coords) {
    const point = x + ' ' + y;
    if (point !== vertices.at(-1)) vertices.push(point);
  }
  if (closed && vertices.at(-1) === vertices[0]) vertices.pop();
  if (vertices.length < (closed ? 3 : 2)) return '';
  return 'M' + vertices.join(' ') + (closed ? 'Z' : '');
}

function building(rings: Position[][]): string {
  const outer = trace(rings[0]!, true);
  if (!outer) return '';
  const holes = rings.slice(1).map(ring => trace(ring, true)).join('');
  return '<path d="' + outer + holes + '"/>';
}

export function campusSvg(features: MapFeature[]): string {
  const roads: string[] = [];
  const paths: string[] = [];
  const buildings: string[] = [];
  for (const { geometry, tippecanoe: { layer } } of features) {
    if (geometry.type === 'LineString' && (layer === 'road' || layer === 'path')) {
      const line = trace(geometry.coordinates, false);
      (layer === 'road' ? roads : paths).push(line);
    } else if (layer === 'building') {
      if (geometry.type === 'Polygon') buildings.push(building(geometry.coordinates));
      if (geometry.type === 'MultiPolygon') buildings.push(...geometry.coordinates.map(building));
    }
  }
  // Only fixed markup and projected numbers go into the inline SVG, never OSM tags.
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${campusWidth} ${campusHeight}">`,
    '<path class="campus-boundary" fill="#edf3e6" stroke="#748865" d="' + trace(CAMPUS_BOUNDARY, true) + '"/>',
    '<path class="campus-roads" fill="none" stroke="#bac1bd" stroke-width="5" d="' + roads.join('') + '"/>',
    '<path class="campus-paths" fill="none" stroke="#9c9386" stroke-width="2" d="' + paths.join('') + '"/>',
    '<g class="campus-buildings" fill="#a2aeb6" fill-rule="evenodd">' + buildings.join('') + '</g>',
    '</svg>',
  ].join('\n');
}
