import { formatDigipin } from './digipin.ts';
import { describeNearestPlace, formatCoordinates, type DroppedPin } from './dropped-pin.ts';
import type { Place } from './places.ts';

/** What a dropped pin's card says, in its popup on the map or above the list of places. */
export function pinCardContent(
  pin: DroppedPin,
  places: readonly Place[],
  linkControl: HTMLElement,
  onRemove: () => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): HTMLElement {
  const content = document.createElement('div');
  content.className = 'place dropped-pin-card';
  content.tabIndex = -1;
  const title = document.createElement('h2');
  title.textContent = 'Dropped pin';
  content.append(title);
  const nearest = describeNearestPlace(places, pin.point, getPlaceName);
  if (nearest) {
    const line = document.createElement('p');
    line.className = 'dropped-pin-nearest';
    line.textContent = nearest;
    content.append(line);
  }
  const facts = document.createElement('dl');
  facts.className = 'dropped-pin-facts';
  for (const [term, value] of [
    ['DIGIPIN', formatDigipin(pin.code)],
    ['Coordinates', formatCoordinates(pin.point)],
  ] as const) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    facts.append(dt, dd);
  }
  content.append(facts);
  const actions = document.createElement('div');
  actions.className = 'dropped-pin-actions';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'place-share-button';
  remove.textContent = 'Remove pin';
  remove.addEventListener('click', onRemove);
  actions.append(linkControl, remove);
  content.append(actions);
  return content;
}
