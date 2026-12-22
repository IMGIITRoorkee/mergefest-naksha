import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import jsQRModule from 'jsqr';
import { parsePlaceId, placeShareUrl } from '../src/place-link.ts';
import type { PlaceCollection } from '../src/places.ts';
import {
  A4, CARD, CARDS_PER_PAGE, cardPosition, cardUrl, fitLink, fitName, LIVE_SITE, PAGE_MARGIN, paintQr,
  type FittedText, type TextBox,
} from '../src/qr-card.ts';

// jsqr is a CommonJS package, so Node and TypeScript disagree on where its function is.
const jsQR = ((jsQRModule as unknown as { default?: unknown }).default ?? jsQRModule) as typeof jsQRModule;

const { features: places } = JSON.parse(
  readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8'),
) as PlaceCollection;

// Canvas isn't available in Node. Real bold text is about 0.55 of its size per letter on average; this is wider.
const measure = (text: string, font: number) => [...text].length * font * 0.6;

/** Draws the QR part of a card into plain pixels, at its real spot, and reads it back. */
function scan(url: string, scale: number): string | undefined {
  const width = CARD.width * scale;
  const height = CARD.height * scale;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const { x, y, size } = CARD.qr;
  paintQr(url, x * scale, y * scale, size * scale, (left, top, w, h) => {
    for (let row = top; row < top + h; row++) {
      for (let col = left; col < left + w; col++) pixels.fill(0, (row * width + col) * 4, (row * width + col) * 4 + 3);
    }
  });
  return jsQR(pixels, width, height)?.data;
}

function assertFits({ font, lines }: FittedText, box: TextBox): void {
  assert.ok(lines.length > 0);
  assert.ok(font >= box.minFont && font <= box.maxFont);
  assert.ok(lines.length * font * box.lineHeight <= box.height + 1e-6, `${lines.length} lines are too tall`);
  for (const line of lines) assert.ok(measure(line, font) <= box.width, `"${line}" is too wide`);
}

test("every place's QR code reads back as its link, at print size and at low resolution", () => {
  assert.ok(places.length > 0);
  for (const { properties } of places) {
    // 16 is what the downloads use. 6 is about 150 dots per inch, a poor printer.
    for (const scale of [16, 6]) {
      const read = scan(cardUrl(properties.id), scale);
      assert.equal(read, `https://imgiitroorkee.github.io/mergefest-naksha/#${properties.id}`);
      assert.equal(parsePlaceId(new URL(read).hash), properties.id);
    }
  }
});

test('a card has the same link as the Share button on the live site', () => {
  assert.equal(cardUrl('central-library'), placeShareUrl(new URL(LIVE_SITE), 'central-library'));
});

test('the QR code is 3 cm wide, with room for its white border', () => {
  const { qr, name, link } = CARD;
  assert.equal(qr.size, 30);
  for (const { properties } of places) {
    let module = Infinity;
    paintQr(cardUrl(properties.id), 0, 0, 3000, (_x, _y, width) => (module = Math.min(module, width / 100)));
    const border = 4 * module;
    assert.ok(qr.y - (name.y + name.height) >= border, `${properties.id}: the name is too close`);
    assert.ok(link.y - (qr.y + qr.size) >= border, `${properties.id}: the link is too close`);
    assert.ok(qr.x >= border);
  }
});

test('names and links of every place fit without being cut', () => {
  for (const { properties } of places) {
    const name = fitName(properties.name, measure);
    assertFits(name, CARD.name);
    assert.equal(name.lines.join(' '), properties.name);
    const url = cardUrl(properties.id);
    const link = fitLink(url, measure);
    assertFits(link, CARD.link);
    assert.equal(link.lines.join(''), url);
  }
});

test('short names are large, and long ones get smaller and wrap', () => {
  const short = fitName('LBS', measure);
  assert.deepEqual(short, { font: CARD.name.maxFont, lines: ['LBS'] });
  const long = fitName('Department of Architecture, Planning and Interdisciplinary Design Studies', measure);
  assertFits(long, CARD.name);
  assert.ok(long.font < short.font);
  assert.ok(long.lines.length > 1);
});

test('a name with one very long word, or far too many words, still stays in its box', () => {
  const word = fitName('A'.repeat(60), measure);
  assertFits(word, CARD.name);
  assert.equal(word.lines.join(''), 'A'.repeat(60));
  const many = fitName('Very long name '.repeat(30), measure);
  assertFits(many, CARD.name);
  assert.ok(many.lines.at(-1)!.endsWith('…'));
});

test('Hindi names wrap between words, and a forced break keeps vowel signs with their letters', () => {
  const name = 'जल एवं नवीकरणीय ऊर्जा विभाग, भारतीय प्रौद्योगिकी संस्थान रुड़की';
  const fitted = fitName(name, measure);
  assertFits(fitted, CARD.name);
  assert.equal(fitted.lines.join(' '), name);
  const forced = fitName('कि'.repeat(60), measure);
  for (const line of forced.lines) assert.match(line, /^(कि)+…?$/u);
});

test('cards fill A4 pages without overlapping or leaving the margins', () => {
  assert.equal(CARDS_PER_PAGE, 12);
  const spots = new Set<string>();
  for (let i = 0; i < CARDS_PER_PAGE; i++) {
    const { page, x, y } = cardPosition(i);
    assert.equal(page, 0);
    assert.ok(x >= PAGE_MARGIN && x + CARD.width <= A4.width - PAGE_MARGIN);
    assert.ok(y >= PAGE_MARGIN && y + CARD.height <= A4.height - PAGE_MARGIN);
    spots.add(`${Math.round(x / CARD.width)},${Math.round(y / CARD.height)}`);
  }
  assert.equal(spots.size, CARDS_PER_PAGE);
  assert.deepEqual(cardPosition(CARDS_PER_PAGE), { ...cardPosition(0), page: 1 });
});
