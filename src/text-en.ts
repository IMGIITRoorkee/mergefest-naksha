// Every line of text on the page that has a Hindi version, in English. The same keys are in text-hi.ts, and the
// typecheck fails if one is missing there. `npm run text-table` prints both side by side.
import { BUILDING_USES, type BuildingUse } from './building-use.ts';
import { CATEGORIES, type Category } from './categories.ts';
import type { Language } from './i18n.ts';
import type { Direction } from './nearby.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
const MOMENT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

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
  directions: 'Directions',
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

  // Walking directions
  directionsToHere: 'Directions to here',
  walkingDirectionsError: 'Could not open walking directions. Please try again.',
  walkingDirectionsHeading: 'Walking directions',
  collapseWalkingDirections: 'Collapse walking directions',
  expandWalkingDirections: 'Expand walking directions',
  closeDirections: 'Close directions',
  walkingStart: 'Start',
  walkingDestination: 'Destination',
  walkingSearch: 'Search places',
  walkingPlaceholder: 'Name or nickname',
  clearPlace: 'Clear place',
  swapPlaces: 'Swap places',
  clearRoute: 'Clear route',
  loadingWalkingNetwork: 'Loading walking network…',
  walkingNetworkLoadFailed: 'Could not load walking directions. Check your connection and try again.',
  retry: 'Retry',
  chooseWalkingPlaces: 'Choose a start and destination to see a walking route.',
  walkingPlaceNotConnected: 'A mapped walking path could not be reached within 100 m of one of these places.',
  walkingRouteDisconnected: 'No connected walking route is mapped between these places.',
  walkingRouteBlocked: 'A current closure blocks the mapped walking route between these places.',
  chooseDifferentPlaces: 'Choose two different places.',
  walkingAbout: 'About',
  walkingMetres: 'm',
  walkingMinutes: 'min',
  walkingAttribution: '© OpenStreetMap contributors',
};

export type Text = typeof en;
