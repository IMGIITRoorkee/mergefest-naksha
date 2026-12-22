import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

/** Reason to skip a test that opens Chromium on a computer without it. CI always runs them. */
export const noChromium: string | false = process.env.CI ? false : await chromium.launch().then(
  async (browser) => { await browser.close(); return false as const; },
  () => 'needs Chromium: npx playwright install chromium --only-shell',
);

const inputs = ['scripts', 'src', 'data', 'index.html', 'cards.html', 'package.json', 'vite.config.ts', 'public'];
const FIXTURE_PREFIX = 'naksha-page-fixture-';
const STALE_FIXTURE_MS = 60 * 60 * 1000;

function pruneStaleFixtures(current: string): void {
  const root = tmpdir();
  const cutoff = Date.now() - STALE_FIXTURE_MS;
  for (const name of readdirSync(root)) {
    if (!name.startsWith(FIXTURE_PREFIX)) continue;
    const path = join(root, name);
    if (path === current) continue;
    try {
      if (statSync(path).mtimeMs < cutoff) rmSync(path, { recursive: true, force: true });
    } catch {
      // Another process may have already removed this fixture.
    }
  }
}

export function buildFixture(options: { images?: boolean } = {}): string {
  const repo = process.cwd();
  const hash = createHash('sha256');
  for (const name of inputs) {
    const path = join(repo, name);
    if (existsSync(path)) hash.update(name).update(spawnSync('tar', ['-cf', '-', name], { cwd: repo }).stdout ?? '');
  }
  const variant = options.images === false ? 'no-images' : 'images';
  const cache = join(tmpdir(), `${FIXTURE_PREFIX}${hash.digest('hex').slice(0, 16)}-${variant}`);
  const ready = join(cache, '.ready');
  pruneStaleFixtures(cache);
  if (!existsSync(ready)) {
    const dir = mkdtempSync(join(tmpdir(), 'naksha-test-build-'));
    for (const name of [...inputs, '.place-image-cache']) {
      if (existsSync(join(repo, name))) cpSync(join(repo, name), join(dir, name), { recursive: true });
    }
    symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'), 'dir');
    const mapBase = existsSync(join(dir, 'public/map/fonts/OFL.txt'))
      ? '/map/'
      : 'https://imgiitroorkee.github.io/mergefest-naksha/map/';
    const env = {
      ...process.env,
      PLACE_BASE: '/',
      SITE_ORIGIN: 'https://example.test',
      VITE_MAP_BASE: mapBase,
      PLACE_IMAGE_CACHE: join(repo, '.place-image-cache'),
      ...(options.images === false ? { PLACE_SKIP_IMAGES: '1' } : {}),
    };
    try {
      for (const [script, args] of [
        ['node_modules/vite/bin/vite.js', ['build']],
        ['scripts/build-place-pages.ts', []],
      ] as const) {
        const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 120_000 });
        if (result.status !== 0) throw new Error(`Fixture build failed:\n${result.stdout}\n${result.stderr}`);
      }
      writeFileSync(join(dir, '.ready'), 'ready');
      try {
        renameSync(dir, cache);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if ((code !== 'EEXIST' && code !== 'ENOTEMPTY' && code !== 'EPERM') || !existsSync(ready)) throw error;
      }
    } finally {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
  }

  const fixture = mkdtempSync(join(tmpdir(), 'naksha-test-copy-'));
  for (const name of [...inputs, 'dist']) {
    if (existsSync(join(cache, name))) cpSync(join(cache, name), join(fixture, name), { recursive: true });
  }
  symlinkSync(join(repo, 'node_modules'), join(fixture, 'node_modules'), 'dir');
  return fixture;
}

export function removeFixture(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
