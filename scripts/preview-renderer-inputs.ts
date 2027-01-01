import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const ENTRY_FILES = ['src/main.ts'] as const;

const HARNESS_FILES = [
  'scripts/build-place-pages.ts',
  'scripts/place-preview-readiness.ts',
  'scripts/preview-renderer-inputs.ts',
  'index.html',
  'vite.config.ts',
] as const;

const WALKABLE_EXTENSIONS = new Set(['.ts', '.mts', '.js', '.mjs']);

/**
 * Local modules imported by `src/main.ts` that do not affect the rendered
 * `?preview-place=<id>` PNG (per-place/event/photo data, popups, interactive
 * controls, search/list UI, print views, offline support, and sharing).
 *
 * When encountered during the import walk, these paths are skipped and their
 * own imports are not traversed. Any shared drawing module imported directly
 * from a preview-relevant file is still discovered and included.
 */
export const NON_PREVIEW_IMPORTS: ReadonlySet<string> = new Set([
  // Data files not drawn globally in previews (`place` is hashed per image).
  'data/places.geojson',
  'data/events.json',
  'data/photos.json',
  'data/closures.json',
  'data/holidays.json',
  'data/retired-place-ids.json',

  // Print views and lazy-loaded UI panels never opened during preview capture.
  'src/print.css',
  'src/print.ts',
  'src/print-map.ts',
  'src/print-map-2d.ts',
  'src/room-panel.ts',
  'src/campus-overview.ts',
  'src/place-editor.ts',
  'src/walk-directions.ts',
  'src/walk-panel.ts',
  'src/walk-layer.ts',
  'src/walk-graph.ts',
  'src/walk-route.ts',

  // Non-drawn interactive, popup, sidebar, and helper modules.
  'src/osm.ts',
  'src/category-filters.ts',
  'src/closure-note.ts',
  'src/closures.ts',
  'src/text.ts',
  'src/text-en.ts',
  'src/text-hi.ts',
  'src/text-directory.ts',
  'src/locate-messages.ts',
  'src/event-list.ts',
  'src/event-link.ts',
  'src/event-watch.ts',
  'src/events.ts',
  'src/fallback-labels.ts',
  'src/holidays.ts',
  'src/move-map.ts',
  'src/nearby.ts',
  'src/path-details.ts',
  'src/open-now.ts',
  'src/opened-place.ts',
  'src/opening-hours.ts',
  'src/popup-placement.ts',
  'src/list-link.ts',
  'src/named-lists.ts',
  'src/place-list.ts',
  'src/place-hit-testing.ts',
  'src/report-issue.ts',
  'src/share-place.ts',
  'src/digipin.ts',
  'src/dropped-pin.ts',
  'src/pin-card.ts',
  'src/long-press.ts',
  'src/map-search.ts',
  'src/place-search.ts',
  'src/global-escape.ts',
  'src/offline.ts',
  'src/today-list.ts',
  'src/saved-places.ts',
  'src/reset-north-control.ts',
  'src/satellite.ts',
  'src/saved-view.ts',
  'src/selection-hold.ts',
  'src/entrances.ts',
  'src/places.ts',
]);

function stripComments(source: string): string {
  // Replace comments while preserving string literals so URLs like `https://`
  // or patterns inside quotes are never mistaken for comments.
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
    (match) => (match.startsWith('//') || match.startsWith('/*') ? ' ' : match),
  );
}

function normalizeSpecifier(specifier: string): string {
  return specifier.split(/[?#]/, 1)[0]!;
}

/**
 * Extracts relative runtime module and asset specifiers from TypeScript or
 * JavaScript source text, ignoring comments and type-only imports/exports.
 */
export function extractLocalImports(source: string): string[] {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];

  // Static `import ... from './x'` and `export ... from './x'` (including multiline).
  // Use `[^;'"]*?` so a clause never spans past a semicolon or a package specifier quote.
  const fromRe = /\b(import|export)\s+(type\s+)?([^;'"]*?)\s+from\s*(['"])(\.\.?\/[^'"]+)\4/g;
  for (const match of cleaned.matchAll(fromRe)) {
    const [, , isTypeOnly, clause, , rawSpecifier] = match;
    if (isTypeOnly) continue;
    // Skip `import { type Foo }` / `export { type Foo }` when every binding is type-only.
    const trimmed = clause!.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const bindings = trimmed.slice(1, -1).split(',').map((part) => part.trim()).filter(Boolean);
      if (bindings.length > 0 && bindings.every((part) => /^type\s+/.test(part))) continue;
    }
    specifiers.push(normalizeSpecifier(rawSpecifier!));
  }

  // Side-effect `import './x'`.
  const sideEffectRe = /\bimport\s*(['"])(\.\.?\/[^'"]+)\1/g;
  for (const match of cleaned.matchAll(sideEffectRe)) {
    specifiers.push(normalizeSpecifier(match[2]!));
  }

  // Dynamic `import('./x')`, ignoring TypeScript `typeof import('./x')` type annotations.
  const dynamicRe = /\bimport\s*\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/g;
  for (const match of cleaned.matchAll(dynamicRe)) {
    const before = cleaned.slice(Math.max(0, match.index! - 16), match.index!);
    if (/\btypeof\s+$/.test(before)) continue;
    specifiers.push(normalizeSpecifier(match[2]!));
  }

  return specifiers;
}

function resolveImport(fromFile: string, specifier: string): string {
  return posix.normalize(posix.join(posix.dirname(fromFile), specifier));
}

function isWalkable(file: string): boolean {
  const dot = file.lastIndexOf('.');
  return dot !== -1 && WALKABLE_EXTENSIONS.has(file.slice(dot));
}

export function previewRendererFiles(
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
  options: { exclude?: ReadonlySet<string> } = {},
): string[] {
  const exclude = options.exclude ?? NON_PREVIEW_IMPORTS;
  const discovered = new Set<string>(HARNESS_FILES);
  const visited = new Set<string>();
  const queue: string[] = [...ENTRY_FILES];

  while (queue.length > 0) {
    const current = posix.normalize(queue.shift()!);
    if (visited.has(current) || exclude.has(current)) continue;
    visited.add(current);
    discovered.add(current);

    if (!isWalkable(current)) continue;
    const source = read(current);
    for (const specifier of extractLocalImports(source)) {
      const target = resolveImport(current, specifier);
      if (exclude.has(target)) continue;
      if (isWalkable(target)) {
        if (!visited.has(target)) queue.push(target);
      } else {
        discovered.add(target);
      }
    }
  }

  return [...discovered].sort();
}

export function previewRendererFingerprint(
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): string {
  const files = previewRendererFiles(read);
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file).update('\0').update(read(file).replaceAll('\r\n', '\n')).update('\0');
  }
  return hash.digest('hex');
}
