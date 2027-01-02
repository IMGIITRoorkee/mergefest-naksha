// Prints every line of text in English and Hindi, side by side, for someone who reads Hindi to check:
//   npm run text-table
import { pathToFileURL } from 'node:url';
import { BUILDING_USES, type BuildingUse } from '../src/building-use.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';
import type { Direction } from '../src/nearby.ts';
import { en, type Text } from '../src/text-en.ts';
import { hi } from '../src/text-hi.ts';

type Lines = { [K in keyof Text as Text[K] extends (...args: never[]) => string ? K : never]: Text[K] };
type Example<K extends keyof Lines> = Lines[K] extends (...args: infer A) => string ? A : never;

const TIME = new Date('2026-12-21T17:30:00+05:30');
const each = <T>(items: T[]) => items.map((item): [T] => [item]);

/** What to fill in for the lines that take a name, number or time. A new line needs an example here. */
const EXAMPLES: { [K in keyof Lines]: (text: Text) => Example<K>[] } = {
  closedPlaces: () => [[2]],
  plannedClosures: () => [[2]],
  previewing: (text) => [[text.moment(TIME)]],
  showingOpenAt: (text) => [[text.moment(TIME)]],
  leftOutToday: () => [['Diwali']],
  leftOutOn: () => [['Diwali']],
  matches: () => [[1], [12]],
  kind: () => each(['Road', 'Path', 'Gate', 'Landmark']),
  numbered: (text) => [[text.kind('Gate'), 1, 3]],
  buildingSide: () => each<Direction>(['north', 'east', 'south', 'west']),
  showAll: () => [[12]],
  showing: () => [['hostel', 1], ['hostel', 12]],
  showingSome: () => [[11, 12], [4, 12]],
  category: () => each(Object.keys(CATEGORIES) as Category[]),
  buildingUse: () => each(Object.keys(BUILDING_USES) as BuildingUse[]),
  placeCount: (text) => [[text.category('health'), 1], [text.category('food'), 12]],
  categoryHidden: (text) => [[text.category('food')]],
  addStar: () => [['Nesci']],
  removeStar: () => [['Nesci']],
  shareLink: () => [['Nesci']],
  linkTo: () => [['Nesci']],
  copyCoordsFor: () => [['Nesci']],
  copied: () => [['29.866000, 77.896000']],
  coordsFor: () => [['Nesci']],
  photoBy: () => [['A. Student']],
  near: () => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
    .map((direction) => [120, direction as Direction]),
  weekday: () => [...[0, 1, 2, 3, 4, 5, 6].map((day): [number] => [day]), [1, true]],
  clock: () => each([0, 120, 540, 750, 1050, 1260]),
  time: () => [[TIME.getTime()]],
  date: () => [[TIME.getTime()]],
  dayAndMonth: () => [[TIME]],
  moment: () => [[TIME]],
  hours: () => [[540, 1050], [0, 120], [1080, 1440]],
  closedForHoliday: () => [['Diwali']],
  openUntil: (text) => [[text.clock(1050), ''], [text.clock(540), text.weekday(1)]],
  usuallyOpenUntil: (text) => [[text.clock(1050), ''], [text.clock(540), text.weekday(1)]],
  opens: (text) => [[text.clock(540), ''], [text.clock(540), text.weekday(1, true)], [text.clock(540), text.dayAndMonth(TIME)]],
  usuallyOpens: (text) => [[text.clock(540), ''], [text.clock(540), text.weekday(1)]],
  hoursMayDiffer: () => [['Diwali']],
  hoursMayDifferToday: () => [['Diwali']],
  mayDiffer: () => [['Diwali']],
  closedDuring: (text) => [[text.hours(780, 840)]],
  closedFrom: (text) => [[text.clock(1080)]],
  closedUntil: (text) => [[text.clock(1080)]],
  placeAt: () => [['Nesci', 120, 'south']],
};

export interface TextRow {
  key: string;
  en: string;
  hi: string;
}

export function textRows(): TextRow[] {
  return (Object.keys(en) as (keyof Text)[]).filter((key) => key !== 'lang').flatMap((key) => {
    if (!(key in EXAMPLES)) return [{ key, en: en[key] as string, hi: hi[key] as string }];
    const lines = (text: Text) =>
      (EXAMPLES[key as keyof Lines](text) as unknown as never[][]).map((args) => (text[key] as (...args: never[]) => string)(...args));
    const hindi = lines(hi);
    return lines(en).map((line, index) => ({ key, en: line, hi: hindi[index]! }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  console.log('| English | Hindi |\n| --- | --- |');
  for (const row of textRows()) console.log(`| ${row.en} | ${row.hi} |`);
}
