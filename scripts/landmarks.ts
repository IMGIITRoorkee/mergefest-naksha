// The campus landmarks drawn as 3D models from zoom 16. See "Add a 3D landmark" in the README.
//
// Each entry names the building's OpenStreetMap outline, the height of its walls, and a list of
// parts. Later parts win where they overlap. Heights are metres above the ground. Sides are the
// sides of the rectangle fitted around the outline; `from` is measured in from that side, and
// `at` moves along it from its middle (towards the east or the north) or names the end it sits at.
// Keep the edges of boxes clear of the outline's walls (well inside or well outside): an edge
// that nearly lines up with a wall leaves a sliver of wall standing.
import {
  all, band, box, circle, columns, dome, osmPart, paint, rim, round, vault, within, type Landmark,
} from './landmark-shapes.ts';

// OpenStreetMap draws the Convocation Hall's roof as a building:part with roof:shape=round and
// roof:colour=green: a barrel vault running the length of the hall.
const CONVOCATION_VAULT = vault(osmPart('way/1222039194'), { base: 8, top: 14, along: 'north-south', tone: 'green' });

// The Main Building's south-west corner block.
const RED_ROOF = box('south', { width: 14, depth: 13.5, from: 22, at: 'west' });

// The stretch of the Library's west side with the colonnade.
const LIBRARY_FRONT = box('west', { width: 37.5, depth: 8, at: 4.25 });

export const LANDMARKS: Landmark[] = [
  {
    // 2-storey white wings around a courtyard, with a domed clock tower behind the north portico.
    osm: 'relation/8255183', name: 'Main Building', height: 11, tone: 'white',
    parts: [
      { area: rim(0.8), base: 11, height: 12 }, // parapet along every edge
      // Taller pavilions at three corners, and on the two bumps either side of the portico.
      { area: box('north', { width: 14, depth: 16, from: 9, at: 'west' }), height: 13 },
      { area: box('north', { width: 14, depth: 17.5, from: 10, at: 'east' }), height: 13 },
      { area: box('south', { width: 14, depth: 13.5, from: 23, at: 'east' }), height: 13 },
      { area: box('north', { width: 15, depth: 17.8, at: -34.8 }), height: 13 },
      { area: box('north', { width: 15, depth: 18.8, at: 34.3 }), height: 13 },
      // Dome, right behind the portico: a square base block, the dome, the clock lantern and
      // the finial, all centred 21.2 m in from the north side.
      { area: box('north', { width: 24, depth: 24.4, from: 9, at: -0.2 }), height: 15 },
      ...dome(round('north', { diameter: 20, from: 11.2, at: -0.2 }), { base: 15, top: 22 }),
      { area: round('north', { diameter: 4, from: 19.2, at: -0.2 }), base: 22, height: 26 },
      { area: round('north', { diameter: 1, from: 20.7, at: -0.2 }), base: 26, height: 28 },
      // Portico: the 18 × 9.4 m bump in the middle of the north side. Open underneath, six
      // columns along its front, a flat roof as tall as the building, and a 0.4 m back wall.
      { area: box('north', { width: 19, depth: 9, at: -0.2 }), height: 10.5, empty: true },
      ...columns('north', { count: 6, span: 15, size: 1.2, height: 10.5, inset: 0.6, at: -0.2 }),
      { area: box('north', { width: 19, depth: 9, at: -0.2 }), base: 10.5, height: 12.5 },
      // The south-west corner has a low red roof instead of a pavilion and parapet.
      { area: RED_ROOF, base: 11, height: 13.5, empty: true },
      ...vault(RED_ROOF, { base: 11, top: 13.5, along: 'east-west', steps: 4, tone: 'terracotta' }),
      // A smaller porch on the 8 m bump of the east wing: four columns under a flat roof, with
      // 0.3 m side walls where the bump meets the wing.
      { area: box('east', { width: 7.4, depth: 3.9, at: 3.8 }), height: 9.5, empty: true },
      ...columns('east', { count: 4, span: 5.4, size: 0.9, height: 9.5, inset: 0.3, at: 3.8 }),
      { area: box('east', { width: 7.4, depth: 3.9, at: 3.8 }), base: 9.5, height: 11.5 },
    ],
  },
  {
    // A long, low hall under a green barrel vault, with a pylon at the middle of the south end.
    osm: 'way/289735662', name: 'Convocation Hall', height: 8, tone: 'pink',
    parts: [
      ...CONVOCATION_VAULT,
      // Its last 2 m at each end: terracotta fins at the back, the white truss lattice at the front.
      ...paint(CONVOCATION_VAULT, band('north', 4), 'terracotta'),
      ...paint(CONVOCATION_VAULT, band('south', 8), 'white'),
      // Pylon with the sun sculpture on top.
      { area: box('south', { width: 4, depth: 2.5 }), height: 18 },
      { area: box('south', { width: 3.5, depth: 3.5 }), base: 18, height: 20.5, tone: 'white' },
      // Entrance canopy on the 8 m bump near the south-east corner: a flat roof on two pillars.
      { area: box('east', { width: 9, depth: 3.2, at: -14.6 }), height: 8, empty: true },
      ...columns('east', { count: 2, span: 6.6, size: 0.6, height: 3.6, at: -14.6 }),
      { area: box('east', { width: 9, depth: 3.2, at: -14.6 }), base: 3.6, height: 4.2 },
    ],
  },
  {
    // A 5-storey off-white block. Its front faces east, where the upper floors stick out over the
    // two bumps; a tall grey slab runs along the north side; an open frame stands on the roof.
    osm: 'way/309750616', name: 'Lecture Hall Complex', height: 18, tone: 'white',
    parts: [
      // The bumps on the east side: the lowest floor is open, the next one half open.
      { area: box('east', { width: 18, depth: 5.5, at: 22.5 }), height: 4, empty: true },
      { area: box('east', { width: 18, depth: 2.75, at: 22.5 }), height: 8, empty: true },
      { area: box('east', { width: 17, depth: 5.5, at: -21 }), height: 4, empty: true },
      { area: box('east', { width: 17, depth: 2.75, at: -21 }), height: 8, empty: true },
      // The slab along the north side, rising 3 m above the roof.
      { area: band('north', 3), height: 21, tone: 'grey' },
      // The roof frame near the north-east corner: two pillars and a beam, 6 m above the roof.
      { area: box('north', { width: 1.2, depth: 1.2, from: 4.5, at: 9 }), base: 18, height: 23, tone: 'grey' },
      { area: box('north', { width: 1.2, depth: 1.2, from: 4.5, at: 19 }), base: 18, height: 23, tone: 'grey' },
      { area: box('north', { width: 11.2, depth: 1.2, from: 4.5, at: 14 }), base: 23, height: 24.2, tone: 'grey' },
    ],
  },
  {
    // Beige sandstone on a red sandstone base, with a raised round section in the middle of the roof.
    osm: 'way/289730185', name: 'Mahatma Gandhi Central Library', height: 12, tone: 'sandstone',
    parts: [
      { area: all(), height: 1.5, tone: 'red-sandstone' },
      { area: rim(0.6), base: 12, height: 12.8 },
      { area: circle(16), base: 12, height: 15 },
      // The front faces west: ten slender columns, the full height of the building, in front of a
      // glass wall. Both follow the gently angled west wall.
      { area: within(rim(3), LIBRARY_FRONT), height: 12, tone: 'glass' },
      { area: within(rim(2.2), LIBRARY_FRONT), height: 11.2, empty: true },
      ...columns('west', { count: 10, span: 34, size: 0.8, height: 11.2, inset: 0.4, at: 4.25 }),
    ],
  },
];
