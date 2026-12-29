import { formatDigipin } from './digipin.ts';
import { describeNearestPlace, formatCoordinates, PIN_NAME_LENGTH, type DroppedPin } from './dropped-pin.ts';
import { nameForm } from './named-lists.ts';
import type { Place } from './places.ts';
import { put, say, type Line } from './text.ts';

/** What a dropped pin's card says, in its popup on the map or above the list of places. */
export function pinCardContent(
  pin: DroppedPin,
  places: readonly Place[],
  linkControl: HTMLElement,
  { qrCardUrl, star, onRename, onRemove, onResize }: {
    qrCardUrl: string;
    /** Left out when this browser can't save anything. */
    star?: HTMLElement;
    onRename: (name: string) => void;
    onRemove: () => void;
    onResize?: () => void;
  },
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): HTMLElement {
  const content = document.createElement('div');
  content.className = 'place dropped-pin-card';
  content.tabIndex = -1;
  const title = document.createElement('h2');
  title.dir = 'auto';
  say(title, (text) => pin.name ?? text.droppedPin);
  content.append(title);
  if (places.length) {
    const line = document.createElement('p');
    line.className = 'dropped-pin-nearest';
    say(line, (text) => describeNearestPlace(places, pin.point, getPlaceName, text)!);
    content.append(line);
  }
  const facts = document.createElement('dl');
  facts.className = 'dropped-pin-facts';
  for (const [term, value] of [
    [() => 'DIGIPIN', formatDigipin(pin.code)],
    [(text) => text.coordinates, formatCoordinates(pin.point)],
  ] satisfies [Line, string][]) {
    const dt = document.createElement('dt');
    say(dt, term);
    const dd = document.createElement('dd');
    put(dd, value);
    facts.append(dt, dd);
  }
  content.append(facts);
  const actions = document.createElement('div');
  actions.className = 'dropped-pin-actions';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'place-share-button';
  say(remove, (text) => text.removePin);
  remove.addEventListener('click', onRemove);
  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'place-share-button';
  say(rename, (text) => (pin.name ? text.changeName : text.addName));
  rename.addEventListener('click', () => {
    const close = () => {
      form.remove();
      actions.hidden = false;
      onResize?.();
      rename.focus();
    };
    const form = nameForm(pin.name ?? '', (name) => {
      onRename(name);
      return undefined;
    }, close, { label: (text) => text.pinName, save: (text) => text.saveName });
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      // Escape anywhere else on the card removes the pin.
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    const input = form.querySelector('input')!;
    input.maxLength = PIN_NAME_LENGTH;
    input.dir = 'auto';
    input.autocomplete = 'off';
    actions.after(form);
    actions.hidden = true;
    onResize?.();
    input.focus();
    input.select();
  });
  const qrCard = document.createElement('a');
  qrCard.className = 'place-share-button';
  qrCard.href = qrCardUrl;
  say(qrCard, (text) => text.qrCard);
  if (star) actions.append(star);
  actions.append(linkControl, qrCard, rename, remove);
  content.append(actions);
  return content;
}
