import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../src/text-en.ts';
import type { ExpressionSpecification } from 'maplibre-gl';
import type { LngLat } from '../src/campus.ts';
import type { Category } from '../src/categories.ts';
import type { Place } from '../src/places.ts';
import {
  canShowAll,
  fitPadding,
  highlightOpacity,
  labelFilter,
  labelSortKey,
  matchBounds,
  matchExpression,
  searchNoteText,
  splitByFilters,
} from '../src/search-results.ts';

function place(id: string, coordinates: LngLat, category: Category = 'bhawan'): Place {
  return {
    type: 'Feature',
    properties: { id, name: id, category },
    geometry: { type: 'Point', coordinates },
  };
}

const govind = place('govind-bhawan', [77.8975, 29.8605]);
const canteen = place('govind-bhawan-canteen', [77.8971, 29.8609], 'food');
const azad = place('azad-bhawan', [77.8914, 29.8653]);
const kasturba = place('kasturba-bhawan', [77.9002, 29.8711]);

const ZOOM: ExpressionSpecification = ['<=', ['get', '_importance'], ['step', ['zoom'], 1, 15, 3]];
const CATEGORY: ExpressionSpecification = ['in', ['get', 'category'], ['literal', ['bhawan', 'food']]];

test('one match: no "Show all" row, but its note and bounds still work', () => {
  assert.equal(canShowAll([govind]), false);
  assert.equal(searchNoteText('govind bhawan', 1, 1), 'Showing 1 place for "govind bhawan"');
  assert.deepEqual(matchBounds([govind]), [govind.geometry.coordinates, govind.geometry.coordinates]);
});

test('many matches: the row counts them and the bounds hold every one', () => {
  const found = [govind, canteen, azad, kasturba];
  assert.equal(canShowAll(found), true);
  assert.equal(en.showAll(found.length), 'Show all 4 on the map');
  assert.equal(searchNoteText('  hostel ', 11, 11), 'Showing 11 places for "hostel"');
  assert.deepEqual(matchBounds(found), [[77.8914, 29.8605], [77.9002, 29.8711]]);
});

test('matches hidden by the legend or Open now are left out and counted', () => {
  const found = [govind, canteen, azad, kasturba];
  const onlyBhawans = (p: Place) => p.properties.category === 'bhawan';

  const { shown, hidden } = splitByFilters(found, onlyBhawans);
  assert.deepEqual(shown, [govind, azad, kasturba]);
  assert.equal(hidden, 1);
  assert.equal(searchNoteText('govind', found.length, shown.length), 'Showing 3 of 4, 1 is hidden by your filters');
  assert.equal(searchNoteText('canteen', 6, 4), 'Showing 4 of 6, 2 are hidden by your filters');
  // The map only fits the places it can show.
  assert.deepEqual(matchBounds(shown), [[77.8914, 29.8605], [77.9002, 29.8711]]);

  const none = splitByFilters([canteen], onlyBhawans);
  assert.deepEqual(none, { shown: [], hidden: 1 });
  assert.equal(searchNoteText('canteen', 1, 0), 'Showing 0 of 1, 1 is hidden by your filters');
  assert.equal(matchBounds(none.shown), undefined);
});

test('nothing matching: no row, no bounds, nothing to move to', () => {
  assert.equal(canShowAll([]), false);
  assert.equal(matchBounds([]), undefined);
  assert.deepEqual(splitByFilters([], () => true), { shown: [], hidden: 0 });
});

test('without a highlight the layers are drawn as before', () => {
  assert.equal(highlightOpacity(undefined), 1);
  assert.deepEqual(labelFilter(ZOOM, CATEGORY, undefined), ['all', ZOOM, CATEGORY]);
  assert.deepEqual(labelSortKey(undefined), ['get', '_sortKey']);
});

test('with a highlight the rest fade and the matches always get a label, placed first', () => {
  const highlight = { query: 'govind', places: [govind, canteen] };
  const isMatch: ExpressionSpecification = ['in', ['get', 'id'], ['literal', ['govind-bhawan', 'govind-bhawan-canteen']]];

  assert.deepEqual(matchExpression(highlight.places), isMatch);
  assert.deepEqual(highlightOpacity(highlight), ['case', isMatch, 1, 0.25]);
  assert.deepEqual(highlightOpacity(highlight, 0.4), ['case', isMatch, 1, 0.4]);
  // Filters still win: a match in an unticked category stays hidden.
  assert.deepEqual(labelFilter(ZOOM, CATEGORY, highlight), ['all', ['any', ZOOM, isMatch], CATEGORY]);
  assert.deepEqual(labelSortKey(highlight), ['case', isMatch, ['-', ['get', '_sortKey'], 10_000], ['get', '_sortKey']]);
});

test('padding keeps the matches clear of the title card, legend and buttons', () => {
  const laptop = { width: 1280, height: 800 };
  const titleCard = { left: 12, top: 12, right: 712, bottom: 262 };
  const legend = { left: 1107, top: 12, right: 1267, bottom: 300 };
  const zoomButtons = { left: 1238, top: 732, right: 1270, bottom: 796 };

  // The title card is cheapest to clear from the top, the legend and buttons from the right.
  assert.deepEqual(fitPadding([titleCard, legend, zoomButtons], laptop), {
    top: 302,
    right: 245,
    bottom: 40,
    left: 72,
  });
});

test('padding on a phone, and when the overlays would leave no room', () => {
  const phone = { width: 360, height: 740 };
  const titleCard = { left: 12, top: 12, right: 348, bottom: 180 };
  assert.deepEqual(fitPadding([titleCard], phone), { top: 220, right: 72, bottom: 40, left: 72 });

  // A card covering almost everything: fall back to the gap so the map can still move.
  const huge = { left: 0, top: 0, right: 360, bottom: 700 };
  assert.deepEqual(fitPadding([huge], phone), { top: 40, right: 72, bottom: 40, left: 72 });
});
