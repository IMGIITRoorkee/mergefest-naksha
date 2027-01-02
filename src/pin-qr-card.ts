// The QR cards page for one dropped pin, from the "QR card" link on the pin's card.
import type { Download } from './cards.ts';
import { cardPng, cardsPdf } from './card-files.ts';
import { drawCard, waitForDevanagariFont } from './draw-card.ts';
import { formatPinHash, type PinLookup } from './dropped-pin.ts';
import { canDraw } from './hindi-font.ts';
import { CARDS_PER_PAGE, isDense, pinCard } from './qr-card.ts';
import { say, text, type Line } from './text.ts';
import { en, type Text } from './text-en.ts';

/**
 * Shows the pin's card in place of the cards for every place, or says why there isn't one.
 * The function returned draws the card again, for when the language changes.
 */
export function showPinCard(found: PinLookup, download: Download, previewScale: number): () => void {
  const main = document.querySelector('main')!;
  const intro = document.querySelector<HTMLElement>('#cards-intro')!;
  const printing = document.querySelector<HTMLElement>('#cards-printing')!;
  for (const part of document.querySelectorAll<HTMLElement>('.download-all')) part.hidden = true;
  const everyPlace = document.createElement('p');
  const link = document.createElement('a');
  link.href = location.pathname + location.search;
  say(link, (words) => words.everyCard);
  everyPlace.append(link);

  if ('error' in found) {
    printing.hidden = true;
    const { error } = found;
    say(intro, (words) => `${error(words)} ${words.noCard}`);
    intro.setAttribute('role', 'alert');
    main.replaceChildren(everyPlace);
    return () => {};
  }

  const { pin } = found;
  // Only a pin without a name has a word of ours on its card.
  const cardIn = (words: Text) => pinCard(pin, canDraw(words.lang) ? words : en);
  const currentCard = () => cardIn(text());
  const card = currentCard();
  say(document.querySelector('title')!, (words) => words.pinCardTitle(pin.name ?? words.droppedPin));
  document.querySelector<HTMLAnchorElement>('.cards-topbar a')!.href = `./${formatPinHash(pin)}`;
  say(document.querySelector('h1')!, (words) => words.pinCardHeading);
  say(intro, (words) => words.pinCardIntro);

  const item = document.createElement('div');
  item.id = 'pin-card';
  const draw = () => {
    const canvas = drawCard(currentCard(), previewScale);
    canvas.setAttribute('role', 'img');
    return say(canvas, (words) => `${words.cardFor(cardIn(words).name)}, ${card.note.join('')}`, 'aria-label');
  };
  let canvas = draw();
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const button = (name: Line, file: string, make: () => Blob | Promise<Blob>) => {
    const element = document.createElement('button');
    element.type = 'button';
    say(element, name);
    element.addEventListener('click', () => void download(file, async () => {
      await waitForDevanagariFont();
      return make();
    }));
    actions.append(element);
  };
  button(() => 'PNG', `naksha-${card.id}.png`, () => cardPng(currentCard()));
  button((words) => words.pdfOneCard, `naksha-${card.id}.pdf`, () => cardsPdf([currentCard()]));
  button((words) => words.pdfFullPage(CARDS_PER_PAGE), `naksha-${card.id}-page.pdf`, () => {
    // The same card each time, so its picture is only made once.
    const same = currentCard();
    return cardsPdf(Array.from({ length: CARDS_PER_PAGE }, () => same));
  });
  item.append(canvas, actions);
  if (isDense(card.url)) {
    const hint = document.createElement('p');
    hint.id = 'dense-hint';
    say(hint, (words) => words.denseCode);
    item.append(hint);
  }
  main.replaceChildren(item, everyPlace);
  const redraw = () => void waitForDevanagariFont().then(() => {
    const next = draw();
    canvas.replaceWith(next);
    canvas = next;
  });
  redraw();
  return redraw;
}
