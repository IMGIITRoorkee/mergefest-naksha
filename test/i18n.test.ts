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
      name_hi: 'महात्मा गाँधी केन्द्रीय पुस्तकालय',
      category: 'academic',
      ...overrides,
    },
    geometry: { type: 'Point', coordinates: [77.894801, 29.865321] },
  };
}

describe('Hindi names (name_hi) and language switching', () => {
  it('validates Devanagari name_hi and rejects empty, whitespace, non-string, or non-Devanagari values', () => {
    assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [samplePlace()] }), []);
    assert.deepEqual(validatePlaces({ type: 'FeatureCollection', features: [samplePlace({ name_hi: undefined })] }), []);

    assert.deepEqual(
      validatePlaces({ type: 'FeatureCollection', features: [samplePlace({ name_hi: 'बहु-गतिविधि केंद्र' })] }),
      [],
    );

    for (const invalid of ['', '   ', 'Central Library', 'केन्द्रीय Library', '12345', ' दीक्षान्त भवन ', 42 as unknown as string]) {
      const errors = validatePlaces({
        type: 'FeatureCollection',
        features: [samplePlace({ name_hi: invalid })],
      });
      assert.equal(errors.some((msg) => msg.includes('name_hi')), true, `Expected error for ${JSON.stringify(invalid)}`);
    }
  });

  it('validates data/places.geojson with verified Devanagari name_hi entries and clean fallback for others', () => {
    const raw = JSON.parse(fs.readFileSync('data/places.geojson', 'utf8')) as PlaceCollection;
    assert.deepEqual(validatePlaces(raw), []);

    const byId = new Map(raw.features.map((f) => [f.properties.id, f]));
    assert.equal(byId.get('architecture-and-planning')?.properties.name_hi, 'वास्तुकला एवं नियोजन');
    assert.equal(byId.get('century-gate')?.properties.name_hi, 'शताब्दी द्वार');
    assert.equal(byId.get('radhakrishnan-bhawan')?.properties.name_hi, 'राधाकृष्णन भवन');
    assert.equal(byId.get('electrical-engineering')?.properties.name_hi, 'विद्युत अभियांत्रिकी विभाग');
    assert.equal(byId.get('hydro-and-renewable-energy')?.properties.name_hi, 'जल एवं नवीकरणीय ऊर्जा विभाग');
    assert.equal(byId.get('physics')?.properties.name_hi, 'भौतिक विज्ञान विभाग');
    assert.equal(byId.get('convocation-hall')?.properties.name_hi, 'दीक्षान्त भवन');
    assert.equal(byId.get('central-library')?.properties.name_hi, 'महात्मा गाँधी केन्द्रीय पुस्तकालय');
    assert.equal(byId.get('cafe-coffee-day')?.properties.name_hi, undefined);
  });

  it('returns name_hi in Hindi mode and falls back to English name when name_hi is omitted', () => {
    const withHindi = samplePlace();
    const withoutHindi = samplePlace({ id: 'cafe-coffee-day', name: 'Cafe Coffee Day', name_hi: undefined });

    assert.equal(displayPlaceName(withHindi, 'en'), 'Mahatma Gandhi Central Library');
    assert.equal(displayPlaceName(withHindi, 'hi'), 'महात्मा गाँधी केन्द्रीय पुस्तकालय');
    assert.equal(displayPlaceName(withoutHindi, 'hi'), 'Cafe Coffee Day');
  });

  it('persists language preference in storage and ignores unknown stored values', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    assert.equal(readLanguage(storage), 'en');
    store.set('language', 'invalid');
    assert.equal(readLanguage(storage), 'en');

    saveLanguage('hi', storage);
    assert.equal(readLanguage(storage), 'hi');
    saveLanguage('en', storage);
    assert.equal(readLanguage(storage), 'en');
  });

  it('matches places searched in either Devanagari or English even when name_hi is omitted', () => {
    const lib = samplePlace();
    const ccd = samplePlace({ id: 'cafe-coffee-day', name: 'Cafe Coffee Day', name_hi: undefined });
    assert.equal(findPlaces([lib, ccd], 'पुस्तकालय').length, 1);
    assert.equal(findPlaces([lib, ccd], '  महात्मा   गाँधी ').length, 1);
    assert.equal(findPlaces([lib, ccd], 'Cafe Coffee').length, 1);
  });
});
