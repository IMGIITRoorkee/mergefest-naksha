// DIGIPIN is India Post's 10-character code for a spot about 4 m across. It
// splits a box around India into a 4x4 grid, picks the cell the spot is in,
// splits that cell again, and so on ten times, writing one symbol per level.
// The method and symbols are from India Post's technical document:
// https://github.com/INDIAPOST-gov/digipin/blob/main/docs/DIGIPIN_Technical_Document.md

const GRID = [
  ['F', 'C', '9', '8'],
  ['J', '3', '2', '7'],
  ['K', '4', '5', '6'],
  ['L', 'M', 'P', 'T'],
] as const;

const BOUNDS = { south: 2.5, north: 38.5, west: 63.5, east: 99.5 };
const LEVELS = 10;
const SYMBOL_PLACE = new Map<string, [row: number, column: number]>(
  GRID.flatMap((row, r) => row.map((symbol, c) => [symbol, [r, c]] as [string, [number, number]])),
);

/** The spot a code stands for: the centre of its cell, and the cell itself. */
export type DigipinArea = {
  lat: number;
  lng: number;
  south: number;
  north: number;
  west: number;
  east: number;
};

/**
 * The DIGIPIN of a spot, as 10 symbols with no spaces, or undefined outside
 * the area DIGIPIN covers. A spot on a line between two cells goes to the
 * cell north or east of it, as India Post's own code does.
 */
export function encodeDigipin(lat: number, lng: number): string | undefined {
  if (!(lat >= BOUNDS.south && lat <= BOUNDS.north && lng >= BOUNDS.west && lng <= BOUNDS.east)) {
    return undefined;
  }
  let { south, north, west, east } = BOUNDS;
  let code = '';
  for (let level = 0; level < LEVELS; level++) {
    const height = (north - south) / 4;
    const width = (east - west) / 4;
    const row = Math.min(3, Math.max(0, 3 - Math.floor((lat - south) / height)));
    const column = Math.min(3, Math.max(0, Math.floor((lng - west) / width)));
    code += GRID[row]![column]!;
    north = south + height * (4 - row);
    south += height * (3 - row);
    west += width * column;
    east = west + width;
  }
  return code;
}

/** The cell a code stands for, or undefined if it isn't a valid DIGIPIN. */
export function decodeDigipin(input: string): DigipinArea | undefined {
  const code = parseDigipin(input);
  if (!code) return undefined;
  let { south, north, west, east } = BOUNDS;
  for (const symbol of code) {
    const [row, column] = SYMBOL_PLACE.get(symbol)!;
    const height = (north - south) / 4;
    const width = (east - west) / 4;
    north -= height * row;
    south = north - height;
    west += width * column;
    east = west + width;
  }
  return { lat: (south + north) / 2, lng: (west + east) / 2, south, north, west, east };
}

/**
 * The 10 symbols of a code someone typed or pasted, or undefined if it isn't
 * one. Case doesn't matter, and spaces and hyphens between symbols are
 * ignored, so "CPM 2347 KTP", "39J 49L L8T4" and an older tool's "39J-49L-L8T4" all work.
 */
export function parseDigipin(input: string): string | undefined {
  const code = input.toUpperCase().replace(/[\s-]+/gu, '');
  return /^[2-9CFJKLMPT]{10}$/u.test(code) ? code : undefined;
}

/**
 * A code split into groups of 3, 4 and 3, as India Post's own tool shows it:
 * "CPM 2347 KTP".
 */
export function formatDigipin(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3, 7)} ${code.slice(7)}`;
}
