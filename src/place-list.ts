import { CATEGORIES } from './categories.ts';
import { groupPlaces, type Place } from './places.ts';

/**
 * Fills the "List of places" panel and connects it to its button.
 * The map is a canvas, so this list is how keyboard and screen reader users reach the places.
 */
export function setUpPlaceList(
  button: HTMLButtonElement,
  dialog: HTMLDialogElement,
  places: Place[],
  onChoose: (place: Place) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  isPlaceVisible?: (place: Place) => boolean,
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

  function renderBody(): void {
    body.replaceChildren();
    const visiblePlaces = isPlaceVisible ? places.filter(isPlaceVisible) : places;
    if (visiblePlaces.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'place-list-empty';
      empty.textContent = 'No places match the active open-hours filter.';
      body.append(empty);
      return;
    }

    for (const group of groupPlaces(visiblePlaces)) {
      const { label, color, darkColor } = CATEGORIES[group.category];

      const heading = document.createElement('h3');
      heading.style.setProperty('--dot-light', color);
      heading.style.setProperty('--dot-dark', darkColor);
      heading.textContent = label;

      const list = document.createElement('ul');
      list.setAttribute('role', 'list');
      for (const place of group.places) {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.dataset.placeId = place.properties.id;
        choose.textContent = getPlaceName(place);
        choose.addEventListener('click', () => {
          dialog.close();
          onChoose(place);
        });
        const item = document.createElement('li');
        item.append(choose);
        list.append(item);
      }

      const section = document.createElement('section');
      section.append(heading, list);
      body.append(section);
    }
  }

  renderBody();
  dialog.replaceChildren(header, body);

  button.addEventListener('click', () => {
    renderBody();
    dialog.showModal();
    title.focus();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => button.focus());

  return { refresh: renderBody };
}
