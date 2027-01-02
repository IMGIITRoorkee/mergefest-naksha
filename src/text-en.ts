// Every line of text on the page that has a Hindi version, in English. The same keys are in text-hi.ts, and the
// typecheck fails if one is missing there. `npm run text-table` prints both side by side.
import { BUILDING_USES, type BuildingUse } from './building-use.ts';
import { CATEGORIES, type Category } from './categories.ts';
import type { Language } from './i18n.ts';
import type { EntranceKind } from './entrances.ts';
import type { Direction } from './nearby.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const MOMENT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});

const LONG_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'long' });

const ENTRANCES: Record<EntranceKind, string> = {
  main: 'Main entrance',
  exit: 'Exit only',
  emergency: 'Emergency exit',
  service: 'Service entrance',
  other: 'Mapped entrance',
};
const ACCESS: Record<string, string> = { no: 'No access', private: 'Private access', customers: 'Customers only' };
const WHEELCHAIR = { yes: 'Wheelchair accessible', limited: 'Limited wheelchair access', no: 'No wheelchair access' };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const unknown = (skipped: number) => (skipped ? ` (${plural(skipped, 'unknown place')} skipped)` : '');

/** "a", "a and b" or "a, b and c". */
const and = (parts: string[]) => [parts.slice(0, -1).join(', '), ...parts.slice(-1)].filter(Boolean).join(' and ');
const UNSAVED = {
  stars: 'Starred places', rooms: 'Saved rooms', starsAndRooms: 'Starred places and saved rooms', someRooms: 'Some rooms or notes',
};

/** "9 am" or "5:30 pm" from minutes since midnight. */
function clock(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  const past = minutes % 60;
  return `${hours % 12 || 12}${past ? `:${String(past).padStart(2, '0')}` : ''} ${hours >= 12 ? 'pm' : 'am'}`;
}

export const en = {
  lang: 'en' as Language,
  otherLanguage: 'हिन्दी',
  switchLanguage: 'भाषा हिन्दी में बदलें',

  // The title card
  subtitle: 'IIT Roorkee campus map · tap a dot to see what it is',
  searchPlaces: 'Search places',
  searchHint: 'Name or nickname',
  clearSearch: 'Clear search',
  matchingPlaces: 'Matching places',
  more: 'More',
  openNow: 'Open now',
  openAt: 'Open at…',
  listOfPlaces: 'List of places',
  pathDetails: 'Path details',
  browseEvents: 'Browse events',
  closedPlaces: (count: number) => `Closed (${count})`,
  plannedClosures: (count: number) => `Planned closures (${count})`,
  addPlace: 'Add a place',
  retryEditor: 'Retry loading place editor',
  dropPin: 'Drop a pin',
  print: 'Print',
  preparing: 'Preparing…',
  printFailed: 'Print failed, try again',
  campusTour: 'Campus tour',
  satellite: '🛰️ Satellite',
  toSatellite: 'Switch to satellite photos',
  map: '🗺️ Map',
  toMap: 'Switch to the map',
  light: '☀️ Light',
  toLight: 'Switch to light mode',
  dark: '🌙 Dark',
  toDark: 'Switch to dark mode',
  dateAndTime: 'Date & time (IST)',
  apply: 'Apply',
  close: 'Close',
  previewing: (time: string) => `Previewing ${time}`,
  resetToNow: 'Reset to now',
  showingOpenNow: 'Showing only places with known opening hours that are open right now.',
  showingOpenAt: (time: string) => `Showing only places with known opening hours open at ${time}.`,
  leftOutToday: (holiday: string) => `Places whose hours may differ today (${holiday}) are left out.`,
  leftOutOn: (holiday: string) => `Places whose hours may differ on ${holiday} are left out.`,
  savedPlaces: 'Starred and recent places',
  starredPlaces: 'Starred places',
  recentPlaces: 'Recent places',
  clear: 'Clear',
  clearRecent: 'Clear recent places',

  // Search
  matches: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
  noMatches: 'No matching places.',
  searchingRooms: 'Searching rooms…',
  roomsUnavailable: 'Room search unavailable. Please try again.',
  searchingMap: 'Searching the map...',
  searchingBuildings: 'Searching mapped buildings…',
  events: 'Events',
  otherBuildings: 'Other mapped buildings',
  mapFeatures: 'Roads, paths and landmarks',
  kind: (kind: 'Road' | 'Path' | 'Gate' | 'Landmark') => kind as string,
  numbered: (kind: string, index: number, count: number) => `${kind} ${index} of ${count}`,
  building: 'Building',
  middleBuilding: 'Middle building',
  buildingSide: (side: Direction) => `${side[0]!.toUpperCase()}${side.slice(1)} building`,
  showAll: (count: number) => `Show all ${count} on the map`,
  showing: (query: string, count: number) => `Showing ${plural(count, 'place')} for "${query}"`,
  showingSome: (shown: number, count: number) =>
    `Showing ${shown} of ${count}, ${count - shown} ${count - shown === 1 ? 'is' : 'are'} hidden by your filters`,
  printResults: 'Print results',
  clearShown: 'Clear the places shown on the map',

  // Categories
  category: (id: Category) => CATEGORIES[id].label as string,
  buildingUse: (id: BuildingUse) => BUILDING_USES[id].label as string,
  categories: 'Categories',
  mapLegend: 'Map legend',
  categoryFilters: 'Category filters',
  places: 'Places',
  buildings: 'Buildings',
  placeCount: (label: string, count: number) => `${label}, ${plural(count, 'place')}`,
  showAllCategories: 'Show all',
  noCategories: 'No categories shown',
  noneInCategories: 'No places match your category filters.',
  noneOpenInCategories: 'No places with known hours are open at this time in the selected categories.',
  categoryHidden: (label: string) => `The ${label} category is hidden by your filters.`,
  notOpenThen: 'This place has no matching opening hours for the selected time.',

  // The popup
  closePopup: 'Close popup',
  osmLink: 'View on OpenStreetMap',
  star: '☆ Star',
  starred: '★ Starred',
  addStar: (name: string) => `Add ${name} to starred`,
  removeStar: (name: string) => `Remove ${name} from starred`,
  addToList: 'Add to list',
  share: 'Share',
  shareLink: (name: string) => `Share a link to ${name}`,
  linkCopied: 'Link copied',
  copyThisLink: 'Copy this link:',
  linkTo: (name: string) => `Link to ${name}`,
  coords: 'Coords',
  copyCoords: 'Copy coordinates',
  copyCoordsFor: (name: string) => `Copy coordinates for ${name}`,
  copied: (what: string) => `Copied ${what}`,
  copyTheseCoords: 'Copy these coordinates:',
  coordsFor: (name: string) => `Coordinates for ${name}`,
  rooms: 'Rooms & floors',
  photoBy: (name: string) => `Photo: ${name}, CC BY-SA 4.0`,
  nearby: 'Nearby',
  near: (meters: number, direction: Direction) => `about ${meters} m ${direction}`,
  correctOnMap: 'Correct on map',
  report: 'Something wrong here? (GitHub ↗)',
  notice: 'Notice',

  // Dates and times, always the time in Roorkee
  weekday: (day: number, isNext = false) => `${isNext ? 'next ' : ''}${DAYS[day]}`,
  clock,
  time: (ms: number) => TIME.format(ms).toLowerCase(), // Newer browsers and Node versions write "PM", older ones "pm".
  date: (ms: number) => DATE.format(ms),
  dayAndMonth: (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  moment(time: Date) {
    const parts = MOMENT.formatToParts(time);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
    return `${get('weekday')}, ${get('day')} ${get('month')} · ${get('hour')}:${get('minute')} IST`;
  },
  hours: (open: number, close: number) =>
    `${open === 0 ? 'Midnight' : clock(open)}–${close === 1440 ? 'midnight' : clock(close)}`,

  // Opening hours. `day` is empty when it's today.
  open24: 'Open 24 hours',
  closed: 'Closed',
  closedNow: 'Closed now',
  closedThen: 'Closed at selected time',
  closedForHoliday: (holiday: string) => `Closed today · ${holiday}`,
  openUntil: (time: string, day: string) => `Open · closes${day && ` ${day}`} at ${time}`,
  usuallyOpenUntil: (time: string, day: string) => `Usually open until${day && ` ${day} at`} ${time}`,
  opens: (time: string, day: string) => `Closed · opens${day && ` ${day}`} at ${time}`,
  usuallyOpens: (time: string, day: string) => `Closed · usually opens${day && ` ${day}`} at ${time}`,
  hoursMayDiffer: (holiday: string) => `hours may differ (${holiday})`,
  hoursMayDifferToday: (holiday: string) => `hours may differ today (${holiday})`,
  weeklyHours: 'Weekly hours',
  today: 'Today',
  nextSevenDays: 'Next seven days in Indian Standard Time',
  mayDiffer: (holiday: string) => `May differ · ${holiday}`,
  closedDuring: (time: string) => `Closed ${time}`,
  closedFrom: (time: string) => `Closed from ${time}`,
  closedUntil: (time: string) => `Closed until ${time}`,

  // Moving over the map with the keyboard
  placeAt: (name: string, meters: number, direction: Direction) => `${name}, ${meters} m ${direction}`,
  noneNearby: 'No place nearby.',
  noneToSelect: 'No visible place nearby to select.',

  // The text-only view
  noWebgl: 'Interactive maps require WebGL2 in your browser. Here are the campus places:',

  // Lists
  myLists: 'My lists',
  newList: 'New list',
  listName: 'List name',
  saveName: 'Save name',
  createList: 'Create list',
  cancel: 'Cancel',
  done: 'Done',
  enterListName: 'Enter a list name.',
  listNameTaken: 'A list with this name already exists.',
  listDeleted: 'This list no longer exists.',
  noLists: 'Create a list using Add to list on any place.',
  emptyList: 'No places in this list.',
  loading: 'Loading…',
  listedBuildingFailed: "This building couldn't load. Open the list again to retry.",
  rename: 'Rename',
  deleteList: 'Delete list',
  printList: 'Print this list',
  printListNamed: (list: string) => `Print this list: ${list}`,
  qrCards: 'QR cards',
  qrCardsFor: (list: string) => `QR cards for ${list}`,
  showOnMap: 'Show on map',
  showOnMapNamed: (list: string) => `Show on map: ${list}`,
  closeNamed: (name: string) => `Close ${name}`,
  saveToMyLists: 'Save to My lists',
  savedToMyLists: 'Saved to My lists',
  savedToMyListsAs: (name: string) => `Saved to My lists as "${name}"`,
  countPlaces: (count: number) => plural(count, 'place'),
  listLoading: (count: number) => `loading ${count} more…`,
  listFailed: (count: number) => `${count} couldn't load, open the list again to retry`,
  listHidden: (count: number) => `${count} hidden by your filters`,
  listSkipped: (count: number) => `${plural(count, 'place')} skipped, no longer on the map`,
  listLinkIncomplete: 'This list link is incomplete. Ask for it to be sent again.',
  listAllGone: (name: string) => `None of the places in "${name}" are on the map any more.`,

  // Saving lists, stars and rooms to a file and reading them back
  exportBackup: 'Export backup',
  importBackup: 'Import backup',
  nothingToExport: 'Star a place, save a room or create a list first to export a backup.',
  exportFailed: "Couldn't export. Check your connection and try again.",
  importFailed: "Couldn't import. Check your connection and try again.",
  exported: (lists: number, stars: number, rooms: number) =>
    `Exported ${and([plural(lists, 'list'), plural(stars, 'starred place'), plural(rooms, 'saved room')])}.`,
  imported: (lists: number, stars: number, rooms: number, notes: number, skipped: number) => `Imported ${and([
    ...(lists ? [plural(lists, 'list')] : []),
    ...(stars ? [plural(stars, 'starred place')] : []),
    ...(rooms ? [plural(rooms, 'saved room')] : []),
    ...(notes ? [plural(notes, 'room note')] : []),
  ])}${unknown(skipped)}.`,
  alreadySaved: (skipped: number) => `Everything in this backup was already saved${unknown(skipped)}.`,
  notSaved: (what: keyof typeof UNSAVED, skipped: number) => `${UNSAVED[what]} couldn't be saved in this browser${unknown(skipped)}.`,
  backupTooLarge: 'This backup file is too large.',
  backupUnreadable: 'Could not read the selected backup file.',
  backupEmpty: 'This backup file is empty.',
  backupNotJson: "This file isn't valid JSON.",
  backupNotNaksha: "This file isn't a valid Naksha backup.",

  // Rooms
  myRooms: 'My rooms',
  noRooms: 'Search for a room, like "APJ 004", and choose Save room.',
  saveRoom: '☆ Save room',
  roomSaved: '★ Saved',
  saveRoomNamed: (room: string) => `Save room ${room} to My rooms`,
  removeRoomNamed: (room: string) => `Remove room ${room} from My rooms`,
  roomGone: "This room isn't on the map any more.",
  noteFor: (room: string) => `Note for ${room}`,
  noteExample: 'Maths, Mon and Wed 9 am',
  saveNote: 'Save note',
  addNote: 'Add note',
  addNoteFor: (room: string) => `Add note for ${room}`,
  editNote: 'Edit note',
  editNoteFor: (room: string) => `Edit note for ${room}`,
  remove: 'Remove',
  removeNamed: (name: string) => `Remove ${name}`,
  loadingDirections: 'Loading directions…',
  directionsFailed: 'Room directions unavailable. Please close this panel and try again.',
  roomPanelFailed: 'Room directions unavailable. Please try again.',
  roomNotFound: (room: string, building: string) =>
    `Room "${room}" was not found in ${building}. Choose a room below or close this panel.`,
  chooseRoom: 'Choose a room for directions.',
  nearestEntrance: 'Nearest entrance:',
  /** A floor or a facility, as the survey of the rooms names it. */
  inSurvey: (label: string) => label,
  noneOnFloor: (kind: string) => `No ${kind} on this floor`,
  shareRoom: 'Share room',
  shareRoomLink: (room: string, building: string) => `Share a link to ${room} in ${building}`,
  floorCredit: (checked: string) => `Approximate layout · Last confirmed ${checked} · Outline © OpenStreetMap contributors`,
  noDiagram: 'Diagram unavailable.',
  roomLinkBroken: 'This room link is invalid.',
  roomLinkGone: 'This room could not be found.',

  // Notices
  dismissNotice: 'Dismiss notice',
  dismissHoliday: 'Dismiss holiday notice',
  holidayToday: (holiday: string) => `Institute holiday today: ${holiday} — office and bank hours follow holiday rules`,
  // Shown while the page is still in English.
  hindiFailed: "Hindi couldn't load. Check your connection and press हिन्दी again.",
  eventGone: 'This event could not be found. It may have been removed.',
  placeNotFound: (id: string) => `Place not found: "${id}"`,
  mappedBuilding: 'Mapped building',
  buildingListFailed: 'Could not load the building list. Try again later.',
  buildingLinkBroken: 'Invalid building link.',
  buildingGone: 'This building could not be found on the map.',
  someBuildingsFailed: ". Some buildings couldn't load",
  loadingMap: 'Loading map…',
  mapFailed: 'Could not download the map. Check your connection and try again.',
  backgroundFailed: 'Background map unavailable. Campus places are still shown.',
  satelliteFailed: "Satellite photos couldn't load, so this is the map instead.",
  mapInterrupted: 'Map interrupted. Search or choose a place below while the map recovers.',
  tryAgain: 'Try again',

  // Finding where you are
  offCampus: "You're not on campus, so your position can't be shown on this map.",
  locationNeedsHttps: 'Your browser only shares your location on https pages.',
  locationBlocked: 'Location is blocked. Allow it for this site in your browser settings to see where you are.',
  locationUnavailable: "Your location isn't available right now. Check that location is turned on and try again.",
  locationTimedOut: 'Finding your location took too long. Please try again.',
  locationFailed: "Couldn't find your location. Please try again.",

  // Using the map offline
  savingOffline: 'Saving campus map for offline use…',
  offlineReady: 'Campus map: Ready offline',
  offlineIncomplete: 'Campus map offline download incomplete',
  offlineMissing: (count: number) => ` (${count} missing)`,
  offlineUnknown: "Offline readiness couldn't be confirmed (cache blocked)",
  retry: 'Retry',
  newMapData: 'New map data available.',
  reload: 'Reload',
  dismissUpdate: 'Dismiss update notice',

  // The map's own buttons
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  wholeCampus: 'Show whole campus',
  switchBuildings: (to: '2D' | '3D') => `Switch to ${to} buildings`,
  resetNorth: 'Reset map orientation',
  findMe: 'Find my location',
  enterFullscreen: 'Enter fullscreen',
  exitFullscreen: 'Exit fullscreen',
  mapLabel: 'Map',
  mapCredit: 'Toggle attribution',

  // Paths and entrances
  pathsInView: 'Paths in view',
  pathsNote: 'Only paths with mapped stairs, ramps or handrail details are listed. Other paths may also have steps.',
  noPaths: 'No path details in view. Try zooming out.',
  pathKind: (kind: 'Stairs' | 'Path') => kind as string,
  stepCount: (count: number) => plural(count, 'step'),
  directionOf: (direction: Direction, place: string) => `${direction} of ${place}`,
  steps: 'Steps',
  ramp: 'Ramp',
  handrail: 'Handrail',
  pathValue: (value: string) => value, // "Yes", "Unknown" or "wheelchair – No, bicycle – Yes"
  entrance: (kind: EntranceKind) => ENTRANCES[kind],
  entranceAccess: (access: string) => ACCESS[access] ?? `Access: ${access}`,
  entranceWheelchair: (access: 'yes' | 'limited' | 'no') => WHEELCHAIR[access],
  onOsm: (label: string) => `${label} on OpenStreetMap`,

  // Dropped pins
  droppedPin: 'Dropped pin',
  pinMarker: (name: string, code: string) => `${name ? `${name}, dropped` : 'Dropped'} pin, DIGIPIN ${code}`,
  coordinates: 'Coordinates',
  meters: (count: number) => `${count} m`,
  kilometers: (count: string) => `${count} km`,
  atPlace: (place: string) => `At ${place}`,
  distanceFrom: (distance: string, place: string) => `${distance} from ${place}`,
  copyLink: 'Copy link',
  copyPinLink: 'Copy a link to this pin',
  qrCard: 'QR card',
  addName: 'Add a name',
  changeName: 'Change name',
  pinName: 'Pin name (optional)',
  removePin: 'Remove pin',
  pinLinkBroken: "This pin link is broken: its DIGIPIN isn't a valid code.",
  pinOffMap: (code: string, distance: string) => `DIGIPIN ${code} is ${distance} from campus, outside this map.`,

  // Events and closures
  whatsOnToday: "What's on today",
  whatsOn: (day: string) => `What's on ${day}`,
  closedToday: 'Closed today',
  comingUp: 'Coming up',
  nothingClosedToday: 'Nothing is closed today.',
  nothingClosedThatDay: 'Nothing is closed on this date.',
  closedOn: (day: string) => `Closed ${day}`,
  dateInRoorkee: 'Date in Roorkee',
  showEvents: 'Show events',
  backToToday: 'Back to today',
  nextEventDay: (day: string) => `Next event day (${day})`,
  noLaterEvents: 'No later scheduled events.',
  noEventsToday: 'No upcoming events today.',
  noEventsThatDay: 'No events on this date.',
  eventCount: (count: number) => plural(count, 'event'),
  previewingEvents: (day: string) => `Previewing events for ${day}. `,
  sharedEvent: 'Shared event',
  onNow: 'On now',
  addToCalendar: 'Add to calendar',
  addToCalendarNamed: (event: string) => `Add to calendar: ${event}`,
  copyEventLink: 'Copy event link',
  copyEventLinkNamed: (event: string) => `Copy event link: ${event}`,
  venueClosedUntil: (time: string) => `Venue closed until ${time}. Check with the organisers.`,
  venueClosedPart: (times: string[]) => `Venue closed for part of this event: ${times.join(' and ')}. Check with the organisers.`,
  chooseRoadClosure: 'Choose a road closure',
  choosePlace: 'Choose a place',

  // The campus tour
  tourPrevious: 'Previous',
  tourPreviousStop: 'Previous tour stop',
  tourPlay: 'Play',
  tourPlayAll: 'Play campus tour',
  tourPause: 'Pause',
  tourPauseAll: 'Pause campus tour',
  tourNext: 'Next',
  tourNextStop: 'Next tour stop',
  tourStop: 'Stop',
  tourStopAll: 'Stop campus tour',
  tourAt: (stop: number, count: number) => `Stop ${stop} of ${count}`,
  tourPausedAt: (stop: number, count: number) => `Paused. Stop ${stop} of ${count}`,
  tourStoppedAt: (stop: number, count: number) => `Stopped. Stop ${stop} of ${count}`,
  tourFailed: "The campus tour couldn't load. Check your connection and press Campus tour again.",

  // Printing
  printMap: 'Print campus map',
  selectAll: 'Select all',
  matchFilters: (count: number) => `Match current filters (${count})`,
  placesSelected: (count: number) => `${plural(count, 'place')} selected`,
  otherListed: 'Other buildings',
  mapTitle: 'Naksha · IIT Roorkee campus map',
  mapOfCampus: 'Map of the campus',
  printFromButton: 'To get the map here, close this and press the Print button.',
  printNoBackground: "The background map couldn't load, so this page only has the campus outline and the places.",
  // Always shown in English, as the device can't draw the Hindi.
  noHindiFont: 'This device has no font for Hindi, so this is in English.',
  longDate: (ms: number) => LONG_DATE.format(ms),
  mapDataCredit: 'Map data © OpenStreetMap contributors',

  // The QR cards page
  qrCardsTitle: 'QR cards · Naksha',
  backToMap: 'Back to the map',
  cardsIntro: 'Stick a card on a building, and anyone who scans it sees that building on the map.',
  cardsPrinting: 'Print the PDF at 100% (“Actual size”), so each QR code comes out 3 cm wide. Then cut along the grey lines.',
  findCard: 'Find a card',
  oneCategory: 'Category',
  allCategories: 'All categories',
  savedList: 'Saved list',
  allPlaces: 'All places',
  showAllPlaces: 'Show all places',
  cardCount: (count: number) => plural(count, 'card'),
  cardFor: (name: string) => `QR card for ${name}`,
  pngFor: (name: string) => `PNG of the card for ${name}`,
  pdfFor: (name: string) => `PDF of the card for ${name}`,
  cardsAsPdf: (count: number, all: boolean, pages: number) =>
    `${all ? `All ${count}` : `${count} matching`} as PDF${count ? ` (${pages} A4 ${pages === 1 ? 'page' : 'pages'})` : ''}`,
  cardsAsPng: (count: number, all: boolean) => `${all ? `All ${count}` : `${count} matching`} as PNG (zip)`,
  makingFile: (file: string) => `Making ${file}…`,
  fileReady: (file: string) => `${file} is ready.`,
  fileFailed: (file: string) => `Couldn't make ${file}. Check your connection and try again.`,
  fullStop: '.',
  noCardsInList: (list: string) => `None of the places in "${list}" have QR cards`,
  cardsLeftOut: (count: number) =>
    `${plural(count, 'building')} not in the directory left out (no QR ${count === 1 ? 'card' : 'cards'})`,
  pinCardTitle: (name: string) => `${name} · QR card · Naksha`,
  pinCardHeading: 'QR card for a pin',
  pinCardIntro: 'Put this card up, and anyone who scans it sees the pin on the map.',
  everyCard: 'QR cards for every place',
  noCard: "There's no card to print.",
  pdfOneCard: 'PDF, one card',
  pdfFullPage: (count: number) => `PDF, full page (${count} cards)`,
  denseCode: 'This long name makes the squares in the code very small. A shorter name is easier to scan.',

  // Keyboard shortcuts
  shortcuts: 'Keyboard shortcuts',
  arrowKeys: 'Arrow keys',
  or: 'or',
  moveMap: 'Move the map',
  zoomInOut: 'Zoom in / out',
  selectNearest: 'Select nearest place',
  showShortcuts: 'Show keyboard shortcuts',
  closeDialog: 'Close dialog',

  // About
  about: 'About',
  aboutNaksha: 'About Naksha',
  aboutLine: 'Naksha is an open, interactive map of IIT Roorkee, built by students',
  // The link to the contributors goes between these two.
  aboutDataFrom: 'Map data from',
  osmContributors: 'OpenStreetMap contributors',
  aboutDataAnd: "(ODbL) and Naksha's own place list.",
  aboutStats: (count: number, date: string) => `${count} places on the map · Last updated ${date}`,
  sourceCode: 'Source code',
  contributing: 'Contributing guide',
  reportProblem: 'Report a problem',
};

export type Text = typeof en;
