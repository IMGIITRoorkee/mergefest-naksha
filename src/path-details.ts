import type { Feature, Position } from 'geojson';
import type { ScreenPoint } from './long-press.ts';

const rampTypes = ['wheelchair', 'bicycle', 'stroller', 'luggage'];
const handrailSides = ['left', 'right', 'center'];

export function pathTags(tags: Record<string, string>) {
  const keys = ['step_count', 'ramp', 'handrail',
    ...rampTypes.map(type => 'ramp:' + type), ...handrailSides.map(side => 'handrail:' + side)];
  return Object.fromEntries(keys.filter(key => tags[key]).map(key => [key, tags[key]!]));
}

function describe(tags: Record<string, unknown>, key: string, variants: string[]): string {
  const values: string[] = [];
  function add(value: unknown, label = '') {
    if (typeof value !== 'string' || !value || value === 'unknown') return;
    values.push(label + value[0]!.toUpperCase() + value.slice(1).replaceAll('_', ' '));
  }
  add(tags[key]);
  for (const variant of variants) add(tags[key + ':' + variant], variant + ' – ');
  return values.join(', ') || 'Unknown';
}

export function pathDetails(tags: Record<string, unknown>) {
  const { osm, kind, step_count: count } = tags;
  if (typeof osm !== 'string' || !/^way\/[1-9]\d*$/.test(osm)) return;
  const ramp = describe(tags, 'ramp', rampTypes);
  const handrail = describe(tags, 'handrail', handrailSides);
  if (kind !== 'steps' && count == null && ramp === 'Unknown' && handrail === 'Unknown') return;
  const steps = /^[1-9]\d*$/.test(String(count)) ? String(count) : 'Unknown';
  const title: 'Stairs' | 'Path' = kind === 'steps' ? 'Stairs' : 'Path';
  return { osm, title, steps, ramp, handrail };
}

export type PathDetails = NonNullable<ReturnType<typeof pathDetails>>;
export type PathHit = PathDetails & { point: ScreenPoint; distance: number };

export function pathsInView(
  features: Feature[],
  project: (position: Position) => ScreenPoint,
  from: ScreenPoint,
  radius = Infinity,
): PathHit[] {
  const ways = new Map<string, PathHit>();
  for (const { geometry, properties } of features) {
    const details = properties && pathDetails(properties);
    if (!details) continue;
    const lines = geometry.type === 'LineString' ? [geometry.coordinates]
      : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
    for (const line of lines) {
      const points = line.map(project);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length2 = dx * dx + dy * dy;
        const t = length2 ? Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.y - a.y) * dy) / length2)) : 0;
        const point = { x: a.x + dx * t, y: a.y + dy * t };
        const distance = Math.hypot(from.x - point.x, from.y - point.y);
        if (distance <= radius && distance < (ways.get(details.osm)?.distance ?? Infinity)) {
          ways.set(details.osm, { ...details, point, distance });
        }
      }
    }
  }
  return [...ways.values()].sort((a, b) => a.distance - b.distance || a.osm.localeCompare(b.osm));
}
