import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { displayPlaceName, readLanguage, saveLanguage } from '../src/i18n.ts';
import { validatePlaces, type Place, type PlaceCollection } from '../src/places.ts';
import { findPlaces } from '../src/search.ts';

function samplePlace(overrides: Partial<Place['properties']> = {}): Place {
  return {
    type: 'Feature',
    properties: {
      id: 'central-library',
      name: 'Mahatma Gandhi Central Library',
      name_hi: 'महात्मा गांधी केंद्रीय पुस्तकालय',
      category: 'academic',
      ...overrides,
    },
    geometry: { type: 'Point', coordinates: [77.894801, 29.865321] },
  };
}

describe('Hindi names (name_hi) and language switching', () => {
  it('validates Devanagari name_hi and rejects empty, whitespace-padded, or non-Devanagari strings', () => {
    assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [samplePlace()] }), []);
    assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [samplePlace({ name_hi: undefined })] }), []);

    // Devanagari with hyphen/punctuation is allowed
    assert.deepEqual(
      validatePlaces({ type: 'FeatureCollection', features: [samplePlace({ name_hi: 'बहु-गतिविधि केंद्र' })] }),
      [],
    );

    const emptyError = validatePlaces({
      type: 'FeatureCollection',
      features: [samplePlace({ name_hi: '' })],
    });
    assert.equal(emptyError.some((msg) => msg.includes('name_hi')), true);

    const latinError = validatePlaces({
      type: 'FeatureCollection',
      features: [samplePlace({ name_hi: 'Central Library' })],
    });
    assert.equal(latinError.some((msg) => msg.includes('Devanagari')), true);

    const mixedError = validatePlaces({
      type: 'FeatureCollection',
      features: [samplePlace({ name_hi: 'केंद्रीय Library' })],
    });
    assert.equal(mixedError.some((msg) => msg.includes('Devanagari')), true);

    const digitsOnlyError = validatePlaces({
      type: 'FeatureCollection',
      features: [samplePlace({ name_hi: '12345' })],
    });
    assert.equal(digitsOnlyError.some((msg) => msg.includes('Devanagari')), true);

    const trimError = validatePlaces({
      type: 'FeatureCollection',
      features: [samplePlace({ name_hi: ' कॉटले भवन ' })],
    });
    assert.equal(trimError.some((msg) => msg.includes('spaces')), true);
  });

  it('every place in data/places.geojson has a valid Devanagari name_hi', () => {
    const raw = JSON.parse(fs.readFileSync('data/places.geojson', 'utf8')) as PlaceCollection;
    assert.ok(raw.features.length > 0);
    for (const feature of raw.features) {
      assert.equal(typeof feature.properties.name_hi, 'string', `${feature.properties.id} missing name_hi`);
      assert.ok(feature.properties.name_hi!.trim().length > 0);
    }
    assert.deepEqual(validatePlaces(raw), []);
  });

  it('returns name_hi in Hindi mode and falls back to name when name_hi is absent or empty', () => {
    const withHindi = samplePlace();
    const withoutHindi = samplePlace({ name_hi: undefined });

    assert.equal(displayPlaceName(withHindi, 'en'), 'Mahatma Gandhi Central Library');
    assert.equal(displayPlaceName(withHindi, 'hi'), 'महात्मा गांधी केंद्रीय पुस्तकालय');
    assert.equal(displayPlaceName(withoutHindi, 'hi'), 'Mahatma Gandhi Central Library');
  });

  it('persists language preference in storage and defaults unknown values to en', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    assert.equal(readLanguage(storage), 'en');
    store.set('language', 'fr');
    assert.equal(readLanguage(storage), 'en');

    saveLanguage('hi', storage);
    assert.equal(readLanguage(storage), 'hi');
    saveLanguage('en', storage);
    assert.equal(readLanguage(storage), 'en');
  });

  it('finds places when searching in Devanagari regardless of extra spaces', () => {
    const places = [samplePlace()];
    assert.equal(findPlaces(places, 'पुस्तकालय').length, 1);
    assert.equal(findPlaces(places, '  महात्मा   गांधी ').length, 1);
  });
});
