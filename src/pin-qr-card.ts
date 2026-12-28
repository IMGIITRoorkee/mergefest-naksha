// The QR cards page for one dropped pin, from the "QR card" link on the pin's card.
import type { Download } from './cards.ts';
import { cardPng, cardsPdf } from './card-files.ts';
import { drawCard, waitForDevanagariFont } from './draw-card.ts';
import { formatPinHash, type PinLookup } from './dropped-pin.ts';
import { CARDS_PER_PAGE, isDense, pinCard } from './qr-card.ts';

/** Shows the pin's card in place of the cards for every place, or says why there isn't one. */
export function showPinCard(found: PinLookup, download: Download, previewScale: number): void {
  const main = document.querySelector('main')!;
  const intro = document.querySelector<HTMLElement>('#cards-intro')!;
  const printing = document.querySelector<HTMLElement>('#cards-printing')!;
  for (const part of document.querySelectorAll<HTMLElement>('.download-all, #lang-toggle')) part.hidden = true;
  const everyPlace = document.createElement('p');
  const link = document.createElement('a');
  link.href = location.pathname + location.search;
  link.textContent = 'QR cards for every place';
  everyPlace.append(link);

  if ('error' in found) {
    printing.hidden = true;
    intro.textContent = `${found.error} There's no card to print.`;
    intro.setAttribute('role', 'alert');
    main.replaceChildren(everyPlace);
    return;
  }

  const card = pinCard(found.pin);
  document.title = `${card.name} · QR card · Naksha`;
  document.querySelector<HTMLAnchorElement>('.cards-topbar a')!.href = `./${formatPinHash(found.pin)}`;
  document.querySelector('h1')!.textContent = 'QR card for a pin';
  intro.textContent = 'Put this card up, and anyone who scans it sees the pin on the map.';

  const item = document.createElement('div');
  item.id = 'pin-card';
  const draw = () => {
    const canvas = drawCard(card, previewScale);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `QR card for ${card.name}, ${card.note.join('')}`);
    return canvas;
  };
  let canvas = draw();
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const button = (text: string, file: string, make: () => Blob | Promise<Blob>) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', () => void download(file, async () => {
      await waitForDevanagariFont();
      return make();
    }));
    actions.append(element);
  };
  button('PNG', `naksha-${card.id}.png`, () => cardPng(card));
  button('PDF, one card', `naksha-${card.id}.pdf`, () => cardsPdf([card]));
  button(`PDF, full page (${CARDS_PER_PAGE} cards)`, `naksha-${card.id}-page.pdf`, () =>
    cardsPdf(Array.from({ length: CARDS_PER_PAGE }, () => card)));
  item.append(canvas, actions);
  if (isDense(card.url)) {
    const hint = document.createElement('p');
    hint.id = 'dense-hint';
    hint.textContent = 'This long name makes the squares in the code very small. A shorter name is easier to scan.';
    item.append(hint);
  }
  main.replaceChildren(item, everyPlace);
  void waitForDevanagariFont().then(() => {
    const next = draw();
    canvas.replaceWith(next);
    canvas = next;
  });
}
