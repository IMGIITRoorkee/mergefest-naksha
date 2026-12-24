import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  NON_PREVIEW_IMPORTS,
  extractLocalImports,
  previewRendererFiles,
  previewRendererFingerprint,
} from '../scripts/preview-renderer-inputs.ts';

test('extractLocalImports ignores comments, type-only imports, and package imports', () => {
  const source = `
    // import './commented.ts';
    /* import { nope } from './block-commented.ts'; */
    import type { Map as MapLibreMap } from 'maplibre-gl';
    import type { Foo } from './type-only.ts';
    import { type Bar, type Baz } from './all-types.ts';
    export type { Qux } from './reexport-type.ts';
    import { a, type b } from './mixed.ts';
    import modelUrl from '../data/model.json?url';
    import rawText from '../data/raw.json?raw';
    import './side-effect.css';
    const mod = await import('./dynamic.ts');
    function f(x: typeof import('./typeof-only.ts')) { return x; }
    export { helper } from './reexport.ts';
    const url = 'https://example.com/a//b';
    import { afterUrl } from './after-url.ts';
  `;
  assert.deepEqual(extractLocalImports(source).sort(), [
    '../data/model.json',
    '../data/raw.json',
    './after-url.ts',
    './dynamic.ts',
    './mixed.ts',
    './reexport.ts',
    './side-effect.css',
  ]);
});

test('previewRendererFiles includes drawing modules, data, and harness files and excludes non-drawn modules', () => {
  const files = new Set(previewRendererFiles());

  for (const required of [
    'src/main.ts',
    'src/basemap.ts',
    'src/landmark-layers.ts',
    'data/landmark-models.json',
    'data/landmark-outlines.json',
    'src/campus.ts',
    'data/campus-boundary.json',
    'src/building-highlight.ts',
    'src/building-use.ts',
    'src/building-mode.ts',
    'src/buildings.ts',
    'src/categories.ts',
    'src/i18n.ts',
    'src/map-fallback.ts',
    'src/maplibre.ts',
    'src/place-filter.ts',
    'src/search-results.ts',
    'src/solar-lighting.ts',
    'src/solar.ts',
    'src/style.css',
    'scripts/build-place-pages.ts',
    'scripts/place-preview-readiness.ts',
    'scripts/preview-renderer-inputs.ts',
    'index.html',
    'vite.config.ts',
  ]) {
    assert.ok(files.has(required), `expected ${required} to be included`);
    assert.ok(existsSync(required), `expected ${required} to exist on disk`);
  }

  for (const excluded of [
    'src/osm.ts',
    'src/report-issue.ts',
    'src/print.ts',
    'data/events.json',
    'data/photos.json',
    'data/places.geojson',
  ]) {
    assert.ok(!files.has(excluded), `expected ${excluded} to be excluded`);
  }
});

test('every NON_PREVIEW_IMPORTS entry is actually reached from src/main.ts', () => {
  const allImported = new Set(previewRendererFiles(undefined, { exclude: new Set() }));
  const stale = [...NON_PREVIEW_IMPORTS].filter((file) => !allImported.has(file)).sort();
  assert.deepEqual(stale, [], `remove stale NON_PREVIEW_IMPORTS entries: ${stale.join(', ')}`);
});

test('previewRendererFingerprint invalidates on drawing inputs and ignores non-drawing files', () => {
  const baseline = previewRendererFingerprint();
  const changed = (path: string) =>
    previewRendererFingerprint((file) =>
      readFileSync(file, 'utf8') + (file === path ? '\n// changed' : ''),
    );

  for (const file of [
    'data/landmark-models.json',
    'src/landmark-layers.ts',
    'data/landmark-outlines.json',
    'data/campus-boundary.json',
    'src/basemap.ts',
    'src/style.css',
    'scripts/place-preview-readiness.ts',
  ]) {
    assert.notEqual(changed(file), baseline, `expected ${file} change to invalidate fingerprint`);
  }

  for (const file of ['src/osm.ts', 'data/events.json', 'README.md']) {
    assert.equal(changed(file), baseline, `expected ${file} change to keep fingerprint`);
  }
});

test('adding a new runtime import to src/main.ts automatically enters the preview fingerprint', () => {
  const baseRead = (file: string) => readFileSync(file, 'utf8');
  const baselineFiles = new Set(previewRendererFiles(baseRead));
  const baselineHash = previewRendererFingerprint(baseRead);

  const virtualFiles: Record<string, string> = {
    'src/new-layer.ts': `import model from '../data/new-model.json?url';\nexport const layerModel = model;\n`,
    'data/new-model.json': '{"type":"FeatureCollection","features":[]}\n',
  };
  const withNewImport = (file: string) => {
    if (file === 'src/main.ts') {
      return `${readFileSync(file, 'utf8')}\nimport { layerModel } from './new-layer.ts';\nvoid layerModel;\n`;
    }
    if (Object.hasOwn(virtualFiles, file)) return virtualFiles[file]!;
    return readFileSync(file, 'utf8');
  };

  const nextFiles = new Set(previewRendererFiles(withNewImport));
  assert.ok(!baselineFiles.has('src/new-layer.ts'));
  assert.ok(nextFiles.has('src/new-layer.ts'));
  assert.ok(nextFiles.has('data/new-model.json'));
  assert.notEqual(previewRendererFingerprint(withNewImport), baselineHash);
});
