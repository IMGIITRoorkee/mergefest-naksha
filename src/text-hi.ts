// The Hindi for each line in text-en.ts. Loaded only when someone picks हिन्दी.
import type { BuildingUse } from './building-use.ts';
import type { Category } from './categories.ts';
import type { Direction } from './nearby.ts';
import type { Text } from './text-en.ts';

const CATEGORY: Record<Category, string> = {
  academic: 'शैक्षणिक',
  bhawan: 'भवन (छात्रावास)',
  'student-life': 'छात्र जीवन',
  sports: 'खेल',
  health: 'स्वास्थ्य',
  services: 'सेवाएँ',
  landmark: 'प्रमुख स्थल',
  food: 'खान-पान',
  shops: 'दुकानें',
};

const BUILDING_USE: Record<BuildingUse, string> = {
  academic: 'शैक्षणिक',
  bhawan: 'भवन (छात्रावास)',
  housing: 'कर्मचारी आवास',
  sports: 'खेल',
  services: 'सेवाएँ',
  other: 'अन्य',
};

const DIRECTION: Record<Direction, string> = {
  north: 'उत्तर',
  'north-east': 'उत्तर-पूर्व',
  east: 'पूर्व',
  'south-east': 'दक्षिण-पूर्व',
  south: 'दक्षिण',
  'south-west': 'दक्षिण-पश्चिम',
  west: 'पश्चिम',
  'north-west': 'उत्तर-पश्चिम',
};

const KIND = { Road: 'सड़क', Path: 'पैदल रास्ता', Gate: 'द्वार', Landmark: 'प्रमुख स्थल' };
const DAYS = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const DATE = new Intl.DateTimeFormat('hi-IN-u-nu-latn', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'long' });
const IST_MINUTES = 330;

/** "शाम 5:30", without the "बजे", so a range needs it only once. */
function hour(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  const past = minutes % 60;
  const part = hours < 4 || hours >= 20 ? 'रात' : hours < 12 ? 'सुबह' : hours < 16 ? 'दोपहर' : 'शाम';
  return `${part} ${hours % 12 || 12}${past ? `:${String(past).padStart(2, '0')}` : ''}`;
}

const clock = (minutes: number) => `${hour(minutes)} बजे`;
const time = (ms: number) => clock((Math.floor(ms / 60_000) + IST_MINUTES) % 1440);
const on = (day: string) => day && `${day} `;

export const hi: Text = {
  lang: 'hi',
  otherLanguage: 'English',
  switchLanguage: 'Switch language to English',

  subtitle: 'आईआईटी रुड़की परिसर मानचित्र · विवरण देखने के लिए बिंदु पर टैप करें',
  searchPlaces: 'स्थान खोजें',
  searchHint: 'नाम या प्रचलित नाम',
  clearSearch: 'खोज मिटाएँ',
  matchingPlaces: 'मिलते-जुलते स्थान',
  more: 'और देखें',
  openNow: 'अभी खुले',
  openAt: 'समय चुनें…',
  listOfPlaces: 'स्थानों की सूची',
  pathDetails: 'रास्तों का विवरण',
  browseEvents: 'कार्यक्रम देखें',
  directions: 'पैदल रास्ता',
  closedPlaces: (count) => `बंद (${count})`,
  addPlace: 'स्थान जोड़ें',
  retryEditor: 'स्थान जोड़ने का फ़ॉर्म फिर से लोड करें',
  dropPin: 'पिन लगाएँ',
  print: 'प्रिंट करें',
  preparing: 'तैयार हो रहा है…',
  printFailed: 'प्रिंट नहीं हुआ, फिर से कोशिश करें',
  campusTour: 'परिसर की सैर',
  satellite: '🛰️ सैटेलाइट',
  toSatellite: 'सैटेलाइट तस्वीरें दिखाएँ',
  map: '🗺️ मानचित्र',
  toMap: 'मानचित्र दिखाएँ',
  light: '☀️ लाइट',
  toLight: 'लाइट मोड चालू करें',
  dark: '🌙 डार्क',
  toDark: 'डार्क मोड चालू करें',
  dateAndTime: 'तारीख और समय (IST)',
  apply: 'लागू करें',
  close: 'बंद करें',
  previewing: (when) => `${when} की स्थिति`,
  resetToNow: 'अभी का समय',
  showingOpenNow: 'केवल वे स्थान दिख रहे हैं जिनके खुलने का समय पता है और जो अभी खुले हैं।',
  showingOpenAt: (when) => `केवल वे स्थान दिख रहे हैं जिनके खुलने का समय पता है और जो इस समय खुले होंगे: ${when}।`,
  leftOutToday: (holiday) => `जिन स्थानों का समय आज (${holiday}) अलग हो सकता है, वे शामिल नहीं हैं।`,
  leftOutOn: (holiday) => `जिन स्थानों का समय ${holiday} पर अलग हो सकता है, वे शामिल नहीं हैं।`,
  savedPlaces: 'तारांकित और हाल के स्थान',
  starredPlaces: 'तारांकित स्थान',
  recentPlaces: 'हाल के स्थान',
  clear: 'हटाएँ',
  clearRecent: 'हाल के स्थान हटाएँ',

  matches: (count) => `${count} परिणाम`,
  noMatches: 'कोई स्थान नहीं मिला।',
  searchingRooms: 'कमरे खोजे जा रहे हैं…',
  roomsUnavailable: 'कमरों की खोज अभी उपलब्ध नहीं है। फिर से कोशिश करें।',
  searchingMap: 'मानचित्र में खोजा जा रहा है…',
  searchingBuildings: 'मानचित्र की इमारतें खोजी जा रही हैं…',
  events: 'कार्यक्रम',
  otherBuildings: 'मानचित्र की अन्य इमारतें',
  mapFeatures: 'सड़कें, रास्ते और प्रमुख स्थल',
  kind: (kind) => KIND[kind],
  numbered: (kind, index, count) => `${kind} (${count} में से ${index})`,
  building: 'इमारत',
  middleBuilding: 'बीच की इमारत',
  buildingSide: (side) => `${DIRECTION[side]} की इमारत`,
  showAll: (count) => `सभी ${count} मानचित्र पर दिखाएँ`,
  showing: (query, count) => `"${query}" के लिए ${count} स्थान ${count === 1 ? 'दिख रहा है' : 'दिख रहे हैं'}`,
  showingSome: (shown, count) =>
    `${count} में से ${shown} ${shown === 1 ? 'दिख रहा है' : 'दिख रहे हैं'}, ${count - shown} आपके फ़िल्टर से ${count - shown === 1 ? 'छिपा है' : 'छिपे हैं'}`,
  printResults: 'परिणाम प्रिंट करें',
  clearShown: 'मानचित्र पर दिखाए गए स्थान हटाएँ',

  category: (id) => CATEGORY[id],
  buildingUse: (id) => BUILDING_USE[id],
  categories: 'श्रेणियाँ',
  mapLegend: 'मानचित्र के संकेत',
  categoryFilters: 'श्रेणियों के फ़िल्टर',
  places: 'स्थान',
  buildings: 'इमारतें',
  placeCount: (label, count) => `${label}, ${count} स्थान`,
  showAllCategories: 'सभी दिखाएँ',
  noCategories: 'कोई श्रेणी नहीं दिख रही',
  noneInCategories: 'चुनी गई श्रेणियों में कोई स्थान नहीं है।',
  noneOpenInCategories: 'चुनी गई श्रेणियों में इस समय खुला कोई स्थान नहीं मिला।',
  categoryHidden: (label) => `"${label}" श्रेणी आपके फ़िल्टर से छिपी है।`,
  notOpenThen: 'चुने गए समय पर इस स्थान के खुले होने की जानकारी नहीं है।',

  closePopup: 'जानकारी बंद करें',
  osmLink: 'OpenStreetMap पर देखें',
  star: '☆ तारांकित करें',
  starred: '★ तारांकित',
  addStar: (name) => `${name} को तारांकित करें`,
  removeStar: (name) => `${name} को तारांकित से हटाएँ`,
  addToList: 'सूची में जोड़ें',
  share: 'साझा करें',
  shareLink: (name) => `${name} का लिंक साझा करें`,
  linkCopied: 'लिंक कॉपी हो गया',
  copyThisLink: 'यह लिंक कॉपी करें:',
  linkTo: (name) => `${name} का लिंक`,
  coords: 'निर्देशांक',
  copyCoords: 'निर्देशांक कॉपी करें',
  copyCoordsFor: (name) => `${name} के निर्देशांक कॉपी करें`,
  copied: (what) => `कॉपी हो गया: ${what}`,
  copyTheseCoords: 'ये निर्देशांक कॉपी करें:',
  coordsFor: (name) => `${name} के निर्देशांक`,
  rooms: 'कमरे और मंज़िलें',
  photoBy: (name) => `फ़ोटो: ${name}, CC BY-SA 4.0`,
  nearby: 'आस-पास',
  near: (meters, direction) => `लगभग ${meters} मी ${DIRECTION[direction]} में`,
  correctOnMap: 'मानचित्र पर सुधारें',
  report: 'यहाँ कुछ गलत है? (GitHub ↗)',
  notice: 'सूचना',

  weekday: (day, isNext) => `${isNext ? 'अगले ' : ''}${DAYS[day]}`,
  clock,
  time,
  date: (ms) => DATE.format(ms),
  dayAndMonth: (date) => date.toLocaleDateString('hi-IN-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
  moment: (when) => `${DATE.format(when)}, ${time(when.getTime())} (IST)`,
  hours: (open, close) => `${hour(open)} से ${clock(close)}`,

  open24: '24 घंटे खुला',
  closed: 'बंद',
  closedNow: 'अभी बंद है',
  closedThen: 'चुने गए समय पर बंद',
  closedForHoliday: (holiday) => `आज बंद है · ${holiday}`,
  openUntil: (at, day) => `खुला है · ${on(day)}${at} बंद होगा`,
  usuallyOpenUntil: (at, day) => `आम तौर पर ${on(day)}${at} तक खुला`,
  opens: (at, day) => `बंद है · ${on(day)}${at} खुलेगा`,
  usuallyOpens: (at, day) => `बंद है · आम तौर पर ${on(day)}${at} खुलता है`,
  hoursMayDiffer: (holiday) => `समय अलग हो सकता है (${holiday})`,
  hoursMayDifferToday: (holiday) => `आज समय अलग हो सकता है (${holiday})`,
  weeklyHours: 'पूरे हफ़्ते का समय',
  today: 'आज',
  nextSevenDays: 'अगले सात दिनों का समय, भारतीय मानक समय में',
  mayDiffer: (holiday) => `समय अलग हो सकता है · ${holiday}`,
  closedDuring: (when) => `बंद: ${when}`,
  closedFrom: (when) => `${when} से बंद`,
  closedUntil: (when) => `${when} तक बंद`,

  placeAt: (name, meters, direction) => `${name}, ${meters} मी ${DIRECTION[direction]} में`,
  noneNearby: 'आस-पास कोई स्थान नहीं है।',
  noneToSelect: 'चुनने के लिए आस-पास कोई स्थान नहीं दिख रहा।',

  noWebgl: 'इंटरैक्टिव मानचित्र के लिए ब्राउज़र में WebGL2 चाहिए। परिसर के स्थान ये हैं:',

  directionsToHere: 'पैदल रास्ता यहाँ तक',
  walkingDirectionsError: 'पैदल रास्ते नहीं खुल सके। फिर कोशिश करें।',
  walkingDirectionsHeading: 'पैदल रास्ता',
  collapseWalkingDirections: 'पैदल रास्ते समेटें',
  expandWalkingDirections: 'पैदल रास्ते खोलें',
  closeDirections: 'रास्ता बंद करें',
  walkingStart: 'शुरुआत',
  walkingDestination: 'मंज़िल',
  walkingSearch: 'जगह खोजें',
  walkingPlaceholder: 'नाम या उपनाम',
  clearPlace: 'जगह हटाएँ',
  swapPlaces: 'जगहें बदलें',
  clearRoute: 'रास्ता साफ़ करें',
  loadingWalkingNetwork: 'पैदल रास्तों का नक्शा लोड हो रहा है…',
  walkingNetworkLoadFailed: 'पैदल रास्ते लोड नहीं हुए। इंटरनेट जाँचकर फिर कोशिश करें।',
  retry: 'फिर कोशिश करें',
  chooseWalkingPlaces: 'पैदल रास्ता देखने के लिए शुरुआत और मंज़िल चुनें।',
  walkingPlaceNotConnected: 'इनमें से किसी जगह से 100 मीटर के भीतर पैदल रास्ता नहीं मिला।',
  walkingRouteDisconnected: 'इन जगहों के बीच जुड़ा हुआ पैदल रास्ता दर्ज नहीं है।',
  walkingRouteBlocked: 'अभी की बंदी इन जगहों के बीच का पैदल रास्ता रोकती है।',
  chooseDifferentPlaces: 'दो अलग-अलग जगहें चुनें।',
  walkingAbout: 'लगभग',
  walkingMetres: 'मीटर',
  walkingMinutes: 'मिनट',
  walkingAttribution: '© OpenStreetMap योगदानकर्ता',
};
