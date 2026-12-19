import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Feature } from 'geojson';
import type { Place } from '../src/places.ts';
import { classifyBuildings, summarize } from '../scripts/classify-buildings.ts';
import { toTileFeatures } from '../scripts/map-data.ts';
import { basemap } from '../src/basemap.ts';
import { BUILDING_USES } from '../src/building-use.ts';
import { CAMPUS_BOUNDS, CAMPUS_CENTER, type LngLat } from '../src/campus.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';

const [LNG, LAT] = CAMPUS_CENTER;
const SIZE = 0.0002;
const IN_TOWN: LngLat = [CAMPUS_BOUNDS.west - 0.005, CAMPUS_BOUNDS.south - 0.005];

/** A square building with its south-west corner at `at`. */
function building(id: number, tags: Record<string, string>, [x, y]: LngLat = CAMPUS_CENTER): Feature {
  return {
    type: 'Feature',
    properties: { '@type': 'way', '@id': id, ...tags },
    geometry: {
      type: 'Polygon',
      coordinates: [[[x, y], [x + SIZE, y], [x + SIZE, y + SIZE], [x, y + SIZE], [x, y]]],
    },
  };
}

function place(category: Category, osm?: string, coordinates: LngLat = [LNG + SIZE / 2, LAT + SIZE / 2]): Place {
  return {
    type: 'Feature',
    properties: { id: `${category}-place`, name: 'Place', category, osm },
    geometry: { type: 'Point', coordinates },
  };
}

function classify(feature: Feature, places: Place[] = []) {
  const { use, rule } = classifyBuildings([feature], places).get('way/1')!;
  return `${use} by ${rule}`;
}

test('a place on the building decides before its tag and name', () => {
  const hostel = building(1, { building: 'university', name: 'Some Hostel' });
  assert.equal(classify(hostel, [place('sports')]), 'sports by place');
  assert.equal(classify(hostel, [place('student-life')]), 'services by place');
  assert.equal(classify(hostel, [place('health')]), 'services by place');
});

test('a landmark leaves the decision to the other rules', () => {
  const landmark = [place('landmark', 'way/1')];
  assert.equal(classify(building(1, { building: 'university' }), landmark), 'academic by tag');
  assert.equal(classify(building(1, { building: 'yes', name: 'Convocation Hall' }), landmark), 'academic by name');
  assert.equal(classify(building(1, { building: 'yes' }), landmark), 'other by none');
});

test('a place linked to the building counts even when its point is outside it', () => {
  const away: LngLat = [LNG + 0.002, LAT];
  assert.equal(classify(building(1, { building: 'yes' }), [place('bhawan', 'way/1', away)]), 'bhawan by place');
  assert.equal(classify(building(1, { building: 'yes' }), [place('bhawan', undefined, away)]), 'other by none');
});

test('a canteen inside a bhawan does not recolour the bhawan', () => {
  const canteen = place('food', 'node/9');
  const places = [canteen, place('bhawan', 'way/1')];
  assert.equal(classify(building(1, { building: 'yes' }), places), 'bhawan by place');
  assert.equal(classify(building(1, { building: 'yes' }), [...places].reverse()), 'bhawan by place');
  assert.equal(classify(building(1, { building: 'yes', name: 'Ganga Bhawan' }), [canteen]), 'bhawan by name');
  // A canteen with its own building.
  assert.equal(classify(building(1, { building: 'yes' }), [canteen]), 'services by place');
  // Neither is linked: the order in the file must not matter.
  const unlinked = [place('services'), place('academic')];
  assert.equal(classify(building(1, { building: 'yes' }), unlinked), 'academic by place');
  assert.equal(classify(building(1, { building: 'yes' }), [...unlinked].reverse()), 'academic by place');
});

test('a place linked to another building does not colour the one under its point', () => {
  const data = [building(1, { building: 'yes' }), building(2, { building: 'yes' }, [LNG + 0.002, LAT])];
  const uses = classifyBuildings(data, [place('academic', 'way/2')]);
  assert.equal(uses.get('way/1')!.use, 'other');
  assert.equal(uses.get('way/2')!.use, 'academic');
});

test("uses OpenStreetMap's building tag when there is no place", () => {
  const byTag = (tag: string) => classify(building(1, { building: tag }));
  assert.equal(byTag('university'), 'academic by tag');
  assert.equal(byTag('university;yes'), 'academic by tag');
  assert.equal(byTag('yes; college'), 'academic by tag');
  assert.equal(byTag('dormitory'), 'bhawan by tag');
  assert.equal(byTag('residential'), 'housing by tag');
  assert.equal(byTag('house'), 'housing by tag');
  assert.equal(byTag('retail'), 'services by tag');
  assert.equal(byTag('roof'), 'other by none');
  assert.equal(byTag('constructor'), 'other by none');
});

test('names are only a last hint, and only for student housing and departments', () => {
  assert.equal(classify(building(1, { building: 'yes', name: 'Ganga Bhawan' })), 'bhawan by name');
  assert.equal(classify(building(1, { building: 'yes', 'name:en': 'Trainee Officers Hostel' })), 'bhawan by name');
  assert.equal(classify(building(1, { building: 'university', name: 'Ganga Bhawan' })), 'academic by tag');
  assert.equal(classify(building(1, { building: 'yes', name: 'Metallurgy Department' })), 'academic by name');
  assert.equal(classify(building(1, { building: 'yes', name: 'Geomatics Engineering' })), 'academic by name');
  assert.equal(classify(building(1, { building: 'yes', name: 'E-Block' })), 'other by none');
  // "residential" alone can't tell a bhawan from staff housing.
  assert.equal(classify(building(1, { building: 'residential', name: 'Radhakrishnan Bhawan' })), 'bhawan by name');
});

test('the mapped grounds around a building decide when its own tag says nothing', () => {
  const grounds = (tags: Record<string, string>): Feature => ({
    type: 'Feature',
    properties: { '@type': 'way', '@id': 9, ...tags },
    geometry: {
      type: 'Polygon',
      coordinates: [[[LNG - 0.001, LAT - 0.001], [LNG + 0.001, LAT - 0.001], [LNG + 0.001, LAT + 0.001], [LNG - 0.001, LAT + 0.001], [LNG - 0.001, LAT - 0.001]]],
    },
  });
  const on = (land: Record<string, string>, tags: Record<string, string> = { building: 'yes' }) => {
    const { use, rule } = classifyBuildings([grounds(land), building(1, tags)], []).get('way/1')!;
    return `${use} by ${rule}`;
  };
  assert.equal(on({ landuse: 'education', name: 'Hydrology' }), 'academic by grounds');
  assert.equal(on({ landuse: 'residential', name: 'Sarojini Bhawan' }), 'bhawan by grounds');
  assert.equal(on({ landuse: 'residential', name: 'Guest House' }), 'other by none');
  assert.equal(on({ amenity: 'hospital' }), 'services by grounds');
  assert.equal(on({ leisure: 'stadium' }), 'sports by grounds');
  // The whole campus is mapped as a university, which says nothing about one building.
  assert.equal(on({ amenity: 'university', name: 'IIT Roorkee' }), 'other by none');
  assert.equal(on({ landuse: 'education' }, { building: 'house' }), 'housing by tag');
});

test('leaves buildings in town alone, unless a place is on them', () => {
  const tagged: Record<string, string>[] = [{ building: 'house' }, { building: 'college' }, { building: 'yes', name: 'City Hostel' }];
  for (const tags of tagged) {
    assert.equal(classify(building(1, tags, IN_TOWN)), 'other by none');
  }
  const town = building(1, { building: 'house' }, IN_TOWN);
  assert.equal(classify(town, [place('services', 'way/1')]), 'services by place');
});

test('every building in the tiles gets a use, and nothing else does', () => {
  const data = [
    building(1, { building: 'university' }),
    building(2, { building: 'yes' }),
    building(3, { leisure: 'pitch' }),
    building(4, { building: 'no', landuse: 'grass' }),
  ];
  const uses = toTileFeatures(data).map(({ properties }) => ('use' in properties ? properties.use : undefined));
  assert.deepEqual(uses, ['academic', 'other', undefined, undefined]);
});

test('counts buildings by the rule that decided them', () => {
  const uses = classifyBuildings([
    building(1, { building: 'university' }),
    building(2, { building: 'college' }),
    building(3, { building: 'yes' }, IN_TOWN),
  ], []);
  assert.deepEqual(summarize(uses), { tag: { academic: 2 }, 'none (off campus)': { other: 1 } });
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

test('labels, place dots and the highlight stand out on every building colour', () => {
  for (const dark of [false, true]) {
    const key = dark ? 'darkColor' : 'color';
    const layer = basemap(new URL('https://example.org/map/'), dark, []).layers.find((l) => l.id === 'building-names');
    const label = (layer?.paint as Record<string, string>)['text-color']!;
    const highlight = dark ? '#5ba4cf' : '#1b435e';
    for (const [use, colors] of Object.entries(BUILDING_USES)) {
      assert.ok(contrast(label, colors[key]) >= 4.5, `label on ${use}, ${key}`);
      assert.ok(contrast(highlight, colors[key]) >= 3, `highlight on ${use}, ${key}`);
      for (const [category, dot] of Object.entries(CATEGORIES)) {
        assert.ok(contrast(dot[key], colors[key]) >= 3, `${category} dot on ${use}, ${key}`);
      }
    }
  }
});
