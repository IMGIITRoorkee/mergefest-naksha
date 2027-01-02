import { CARD, CARDS_PER_PAGE, cardPosition, type Card } from './qr-card.ts';
import { drawCard, PRINT_SCALE } from './draw-card.ts';
import { text } from './text.ts';

// toBlob would be the usual way, but Chrome can wait a second before each one, which adds up to
// half a minute for a zip of every card.
function pngBytes(card: Card): Uint8Array<ArrayBuffer> {
  const dataUrl = drawCard(card, PRINT_SCALE).toDataURL('image/png');
  return Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (character) => character.charCodeAt(0));
}

export function cardPng(card: Card): Blob {
  return new Blob([pngBytes(card)], { type: 'image/png' });
}

/** Every card as its own PNG, in one zip. */
export async function cardsZip(cards: Card[]): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const card of cards) {
    files[`${card.id}.png`] = pngBytes(card);
  }
  // PNGs are already compressed, so level 0 only packs them together.
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
}

/** The cards on A4 pages, with light lines to cut along. Uses the same pictures as the PNGs, so Hindi works too. */
export async function cardsPdf(cards: Card[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: text().qrCardsTitle });
  // The same card can come more than once, to fill a page.
  const pictures = new Map<Card, Uint8Array>();
  for (const [index, card] of cards.entries()) {
    const { x, y } = cardPosition(index);
    if (index > 0 && index % CARDS_PER_PAGE === 0) pdf.addPage('a4');
    const picture = pictures.get(card) ?? pngBytes(card);
    pictures.set(card, picture);
    pdf.addImage(picture, 'PNG', x, y, CARD.width, CARD.height, card.id, 'FAST');
    pdf.setDrawColor(170);
    pdf.setLineWidth(0.15);
    pdf.rect(x, y, CARD.width, CARD.height);
  }
  return pdf.output('blob');
}
