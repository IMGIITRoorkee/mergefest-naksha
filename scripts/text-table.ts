// Prints every line of text in English and Hindi, side by side, for someone who reads Hindi to check:
//   npm run text-table
import { pathToFileURL } from 'node:url';
import { BUILDING_USES, type BuildingUse } from '../src/building-use.ts';
import { CATEGORIES, type Category } from '../src/categories.ts';
import type { EntranceKind } from '../src/entrances.ts';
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
  printListNamed: () => [['Nesci']],
  qrCardsFor: () => [['Nesci']],
  showOnMapNamed: () => [['Nesci']],
  closeNamed: () => [['Nesci']],
  savedToMyListsAs: () => [['Nesci']],
  listAllGone: () => [['Nesci']],
  countPlaces: () => [[1], [12]],
  listLoading: () => [[1], [12]],
  listFailed: () => [[1], [12]],
  listHidden: () => [[1], [12]],
  listSkipped: () => [[1], [12]],
  exported: () => [[1, 1, 1], [2, 12, 0]],
  imported: () => [[1, 1, 1, 1, 0], [2, 12, 3, 2, 1], [2, 0, 1, 0, 3], [0, 1, 0, 0, 0]],
  alreadySaved: () => [[0], [1], [3]],
  notSaved: () => [['stars', 0], ['rooms', 3], ['starsAndRooms', 0], ['someRooms', 0]],
  saveRoomNamed: () => [['004']],
  removeRoomNamed: () => [['004']],
  noteFor: () => [['004']],
  addNoteFor: () => [['004']],
  editNoteFor: () => [['004']],
  removeNamed: () => [['004']],
  roomNotFound: () => [['999', 'Nesci']],
  inSurvey: () => [['Ground floor (0)'], ['Lift']],
  noneOnFloor: () => [['lift'], ['toilet']],
  shareRoomLink: () => [['004', 'Nesci']],
  floorCredit: () => [['2026-12-23']],
  holidayToday: () => [['Diwali']],
  placeNotFound: () => [['old-place']],
  offlineMissing: () => [[3]],
  switchBuildings: () => [['2D'], ['3D']],
  pathKind: () => [['Stairs'], ['Path']],
  stepCount: () => [[1], [12]],
  directionOf: () => [['south', 'Nesci']],
  pathValue: () => [['Unknown'], ['wheelchair – No, bicycle – Yes'], ['left – Yes']],
  entrance: () => each<EntranceKind>(['main', 'exit', 'emergency', 'service', 'other']),
  entranceAccess: () => [['no'], ['private'], ['customers'], ['permit']],
  entranceWheelchair: () => [['yes'], ['limited'], ['no']],
  onOsm: (text) => [[text.entrance('main')]],
  pinMarker: () => [['', 'CPM-235-JP5M'], ['Nesci', 'CPM-235-JP5M']],
  meters: () => [[40]],
  kilometers: () => [['1.2']],
  atPlace: () => [['Nesci']],
  distanceFrom: (text) => [[text.meters(40), 'Nesci']],
  pinOffMap: (text) => [['CPM-235-JP5M', text.kilometers('12')]],
  whatsOn: (text) => [[text.date(TIME.getTime())]],
  closedOn: (text) => [[text.date(TIME.getTime())]],
  nextEventDay: (text) => [[text.date(TIME.getTime())]],
  eventCount: () => [[1], [12]],
  previewingEvents: (text) => [[text.date(TIME.getTime())]],
  addToCalendarNamed: () => [['Nesci']],
  copyEventLinkNamed: () => [['Nesci']],
  venueClosedUntil: (text) => [[text.clock(1200)]],
  venueClosedPart: (text) => [[[text.hours(780, 840)]], [[text.hours(780, 840), text.hours(1080, 1140)]]],
  tourAt: () => [[2, 8]],
  tourPausedAt: () => [[2, 8]],
  tourStoppedAt: () => [[2, 8]],
  matchFilters: () => [[12]],
  placesSelected: () => [[1], [12]],
  longDate: () => [[TIME.getTime()]],
  cardCount: () => [[1], [12]],
  cardFor: () => [['Nesci']],
  pngFor: () => [['Nesci']],
  pdfFor: () => [['Nesci']],
  cardsAsPdf: () => [[0, false, 0], [1, false, 1], [58, true, 5]],
  cardsAsPng: () => [[1, false], [58, true]],
  makingFile: () => [['naksha-cards.zip']],
  fileReady: () => [['naksha-cards.zip']],
  fileFailed: () => [['naksha-cards.zip']],
  noCardsInList: () => [['Nesci']],
  cardsLeftOut: () => [[1], [2]],
  pinCardTitle: () => [['Nesci']],
  pdfFullPage: () => [[12]],
  aboutStats: () => [[63, '29 December']],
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
