import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Place, PlaceCollection } from '../src/places.ts';
import { findPlaces } from '../src/search.ts';

const text = readFileSync(new URL('../data/places.geojson', import.meta.url), 'utf8');
const { features } = JSON.parse(text) as PlaceCollection;
const ids = (query: string) => findPlaces(features, query).map((place) => place.properties.id);

test('finds the campus nicknames, ignoring case, dots and spaces', () => {
  const examples = [
    [' m.B. ', 'main-building'],
    ['L H C', 'lecture-hall-complex'],
    ['mgcl', 'central-library'],
    ['sac', 'student-activity-centre'],
    ['mac', 'multi-activity-centre'],
    ['lbs', 'lbs-stadium'],
  ] as const;
  for (const [query, id] of examples) {
    assert.deepEqual(ids(query), [id]);
  }
});

test('matches a name from the start of any word', () => {
  assert.deepEqual(ids('thom'), ['main-building']);
  assert.deepEqual(ids('thomason build'), ['main-building']);
  assert.deepEqual(ids('postoffice'), ['post-office']);
  assert.deepEqual(ids('omason'), []);
});

test('skips empty and unmatched queries', () => {
  assert.deepEqual(ids(' . '), []);
  assert.deepEqual(ids('somewhere else'), []);
});

test('finds categories by normalized terms without expanding short queries or typos', () => {
  const bhawans = features.filter((p) => p.properties.category === 'bhawan').map((p) => p.properties.id);
  assert.deepEqual(ids('hostel'), bhawans);
  assert.deepEqual(ids('H. O S'), [...ids('hospital'), ...bhawans]);
  assert.equal(ids('hospital')[0], 'institute-hospital');
  assert.deepEqual(ids('sports'), ['lbs-stadium', 'major-dhyan-chand-stadium', 'swimming-pool']);
  assert.deepEqual(ids('s. p'), []);
  assert.deepEqual(ids('hostle'), []);
});

test('ranks exact and prefix matches before shared keywords, returning each place once', () => {
  function example(name: string, aliases: string[] = []): Place {
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [77.896, 29.865] },
      properties: { id: name.toLowerCase(), name, category: 'academic', aliases, keywords: ['Art room', 'arts'] },
    };
  }
  const places = [example('Studio'), example('Gallery'), example('Artisan'), example('Centre', ['ART'])];
  const names = (query: string) => findPlaces(places, query).map((p) => p.properties.name);
  assert.deepEqual(names('a.r'), ['Artisan', 'Centre']);
  assert.deepEqual(names('ART'), ['Centre', 'Artisan', 'Studio', 'Gallery']);
  assert.deepEqual(names('A.rt r'), ['Studio', 'Gallery', 'Artisan', 'Centre']);
});
