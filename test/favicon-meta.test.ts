import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cardsHtml = readFileSync(new URL('../cards.html', import.meta.url), 'utf8');
const faviconSvg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');

function metaContent(html: string, attr: 'name' | 'property', key: string): string | undefined {
  const tag = html.match(new RegExp(`<meta\\b[^>]*\\b${attr}="${key}"[^>]*>`, 'i'))?.[0];
  return tag?.match(/\bcontent="([^"]*)"/i)?.[1];
}

function assertFaviconLink(html: string, fileName: string): void {
  const linkTag = html.match(/<link\b[^>]*\brel="icon"[^>]*>/i)?.[0];
  assert.ok(linkTag, `expected a <link rel="icon"> tag in ${fileName}`);
  assert.match(linkTag, /\btype="image\/svg\+xml"/i);

  const href = linkTag.match(/\bhref="([^"]+)"/i)?.[1];
  assert.ok(href, `expected href on favicon <link> tag in ${fileName}`);
  assert.equal(new URL(href, 'https://example.test/').pathname, '/favicon.svg');
  assert.equal(
    new URL(href, 'https://example.test/iitr-campus-map/pr-12/').pathname,
    '/iitr-campus-map/pr-12/favicon.svg',
  );
}

test('favicon SVG exists in public/ and uses the map navy', () => {
  assert.match(faviconSvg, /^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(faviconSvg, /viewBox="0 0 64 64"/);
  assert.match(faviconSvg, /#1b435e/i);
  assert.match(faviconSvg, /<\/svg>\s*$/);
});

test('index.html and cards.html link the favicon with a path that works under PR preview subpaths', () => {
  assertFaviconLink(indexHtml, 'index.html');
  assertFaviconLink(cardsHtml, 'cards.html');
});

test('index.html includes Open Graph and Twitter card link-preview meta tags', () => {
  const title = indexHtml.match(/<title>([^<]+)<\/title>/i)?.[1];
  const description = metaContent(indexHtml, 'name', 'description');

  assert.ok(title);
  assert.ok(description);
  assert.equal(metaContent(indexHtml, 'property', 'og:type'), 'website');
  assert.equal(metaContent(indexHtml, 'property', 'og:title'), title);
  assert.equal(metaContent(indexHtml, 'property', 'og:description'), description);
  assert.equal(metaContent(indexHtml, 'name', 'twitter:card'), 'summary');
});
