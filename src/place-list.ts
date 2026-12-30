import { CATEGORIES } from './categories.ts';
import type { LngLat } from './campus.ts';
import { formatNearMeDistance, nearestPlaces } from './near-me.ts';
import { setUpMyRooms, type MyRooms } from './my-rooms.ts';
import { setUpMyLists, type ListSource, type ShowListOnMap } from './named-lists.ts';
import { groupPlaces, type ListedPlace, type Place } from './places.ts';
import type { BackupResolvers } from './backup.ts';
import type { NamedPlaceList, NamedPlaceLists, SavedPlaces } from './saved-places.ts';

/**
 * Fills the "List of places" panel and connects it to its button.
 * The map is a canvas, so this list is how keyboard and screen reader users reach the places.
 */
export function setUpPlaceList(
  button: HTMLButtonElement,
  dialog: HTMLDialogElement,
  places: Place[],
  lists: NamedPlaceLists,
  source: ListSource,
  onChoose: (place: ListedPlace) => void,
  showOnMap: ShowListOnMap,
  printList: (list: NamedPlaceList, opener: HTMLButtonElement) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  isPlaceVisible?: (place: Place) => boolean,
  myRooms?: MyRooms,
  getNearMeLocation?: () => LngLat | undefined,
  backup?: { saved: SavedPlaces | undefined; resolve: ((id: string) => string | undefined) | BackupResolvers; onImported?: () => void },
): { refresh: () => void } {
  const title = document.createElement('h2');
  title.id = 'place-list-title';
  title.textContent = 'List of places';
  title.tabIndex = -1;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'place-list-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());

  const header = document.createElement('div');
  header.className = 'place-list-header';
  header.append(title, close);

  const body = document.createElement('div');
  body.className = 'place-list-body';
  function choosePlace(place: ListedPlace): void {
    // Restore focus first, then let onChoose move it to the place details.
    dialog.close();
    onChoose(place);
  }
  const myLists = document.createElement('section');
  const refreshLists = setUpMyLists(myLists, lists, source, choosePlace, {
    available: showOnMap.available,
    show(list) {
      dialog.close();
      showOnMap.show(list);
    },
  }, printList, backup);

  const saved = document.createElement('div');
  saved.append(myLists);
  let refreshRooms: (() => void) | undefined;
  if (myRooms) {
    const section = document.createElement('section');
    refreshRooms = setUpMyRooms(section, myRooms);
    saved.append(section);
  }
  const nearMeSection = document.createElement('section');
  nearMeSection.className = 'near-me-section';
  nearMeSection.hidden = true;

  const nearMeHeading = document.createElement('h3');
  nearMeHeading.className = 'place-list-category';
  nearMeHeading.textContent = 'Near me';

  const nearMeList = document.createElement('ul');
  nearMeList.setAttribute('role', 'list');
  nearMeSection.append(nearMeHeading, nearMeList);
  body.append(nearMeSection, saved);

  function renderBody(): void {
    // Leave the saved lists' and rooms' controls mounted so a clock tick cannot blur them.
    while (saved.nextSibling) saved.nextSibling.remove();

    nearMeList.replaceChildren();
    nearMeSection.hidden = true;
    const visiblePlaces = isPlaceVisible ? places.filter(isPlaceVisible) : places;
    const location = getNearMeLocation?.();
    if (location) {
      for (const { place, meters } of nearestPlaces(location, visiblePlaces)) {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.dataset.nearMePlaceId = place.properties.id;
        choose.textContent = `${getPlaceName(place)} — ${formatNearMeDistance(meters)}`;
        choose.addEventListener('click', () => choosePlace(place));

        const item = document.createElement('li');
        item.append(choose);
        nearMeList.append(item);
      }
      nearMeSection.hidden = nearMeList.childElementCount === 0;
    }
    for (const group of groupPlaces(visiblePlaces)) {
      const { label, color, darkColor } = CATEGORIES[group.category];

      const heading = document.createElement('h3');
      heading.className = 'place-list-category';
      heading.style.setProperty('--dot-light', color);
      heading.style.setProperty('--dot-dark', darkColor);
      heading.textContent = label;

      const list = document.createElement('ul');
      // Safari stops calling it a list once CSS removes the bullets, unless the role is explicit.
      list.setAttribute('role', 'list');
      for (const place of group.places) {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.dataset.placeId = place.properties.id;
        choose.textContent = getPlaceName(place);
        choose.addEventListener('click', () => choosePlace(place));
        const item = document.createElement('li');
        item.append(choose);
        list.append(item);
      }
      body.append(heading, list);
    }
  }

  renderBody();
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.append(header, body);

  button.addEventListener('click', () => {
    renderBody();
    refreshLists();
    refreshRooms?.();
    for (const btn of body.querySelectorAll<HTMLButtonElement>('button[data-place-id]')) {
      const found = places.find((p) => p.properties.id === btn.dataset.placeId);
      if (found) btn.textContent = getPlaceName(found);
    }
    // A modal <dialog> closes on Escape and returns focus to the button by itself.
    dialog.showModal();
    body.scrollTop = 0;
    title.focus();
  });

  return {
    refresh() {
  if (!dialog.open) return;

  const scroll = body.scrollTop;
  const focused = document.activeElement;

  const nearMeId =
    focused instanceof HTMLButtonElement && body.contains(focused)
      ? focused.dataset.nearMePlaceId
      : undefined;

  const placeId =
    focused instanceof HTMLButtonElement && body.contains(focused)
      ? focused.dataset.placeId
      : undefined;

  renderBody();

  const selector = nearMeId
    ? `button[data-near-me-place-id="${CSS.escape(nearMeId)}"]`
    : placeId
      ? `button[data-place-id="${CSS.escape(placeId)}"]`
      : undefined;

  if (selector) {
    (body.querySelector<HTMLButtonElement>(selector) ?? title)
      .focus({ preventScroll: true });
  }

  body.scrollTop = scroll;
},
  };
}

/** Shows an accessible chooser when multiple place dots overlap. */
export function showPlaceChoices(
  places: Place[],
  onChoose: (place: Place) => void,
  returnFocusTo: HTMLElement,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): void {
  if (places.length === 0) return;
  if (places.length === 1) {
    onChoose(places[0]!);
    return;
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'place-list';
  const title = document.createElement('h2');
  title.textContent = 'Choose a place';
  title.tabIndex = -1;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'place-list-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());

  const header = document.createElement('div');
  header.className = 'place-list-header';
  header.append(title, close);

  const body = document.createElement('div');
  body.className = 'place-list-body';
  const list = document.createElement('ul');
  list.setAttribute('role', 'list');

  for (const place of places) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = getPlaceName(place);
    button.addEventListener('click', () => {
      dialog.close();
      onChoose(place);
    });
    const item = document.createElement('li');
    item.append(button);
    list.append(item);
  }

  body.append(list);
  dialog.setAttribute('aria-labelledby', 'place-choice-title');
  title.id = 'place-choice-title';
  dialog.append(header, body);
  document.body.append(dialog);

  dialog.addEventListener('close', () => {
    dialog.remove();
    returnFocusTo.focus();
  }, { once: true });

  dialog.showModal();
  title.focus();
}
