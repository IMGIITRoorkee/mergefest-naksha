import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placePreviewReadinessError, type PlacePreviewReadiness } from '../scripts/place-preview-readiness.ts';

const ready: PlacePreviewReadiness = {
  idle: true,
  styleLoaded: true,
  tilesLoaded: true,
  sourceLoaded: true,
  roadFeatureCount: 12,
  buildingFeatureCount: 4,
};

test('preview readiness requires the loaded OSM source and visible road and building features', () => {
  assert.equal(placePreviewReadinessError(ready, 1), undefined);
  assert.match(
    placePreviewReadinessError({ ...ready, roadFeatureCount: 0, buildingFeatureCount: 0 }, 1)!,
    /No road features are visible/,
  );
  assert.match(
    placePreviewReadinessError({ ...ready, buildingFeatureCount: 0 }, 1)!,
    /No building features are visible/,
  );
});

test('preview readiness rejects idle fallback maps and unfinished or failed tiles', () => {
  assert.match(placePreviewReadinessError({ ...ready, idle: false }, 1)!, /did not reach idle/);
  assert.match(placePreviewReadinessError({ ...ready, styleLoaded: false }, 1)!, /style is not loaded/);
  assert.match(placePreviewReadinessError({ ...ready, tilesLoaded: false }, 1)!, /still loading/);
  assert.match(placePreviewReadinessError({ ...ready, sourceLoaded: false }, 1)!, /source is still loading/);
  assert.match(placePreviewReadinessError(ready, 0)!, /No OSM vector tile responses succeeded/);
  assert.equal(placePreviewReadinessError({ ...ready, error: 'Tile request failed: 404' }, 1), 'Tile request failed: 404');
});
