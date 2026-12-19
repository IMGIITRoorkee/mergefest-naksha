import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const inputs = ['scripts', 'src', 'data', 'index.html', 'vite.config.ts', 'public'];

export function buildFixture(options: { images?: boolean } = {}): string {
  const repo = process.cwd();
  const hash = createHash('sha256');
  for (const name of inputs) {
    const path = join(repo, name);
    if (existsSync(path)) hash.update(name).update(spawnSync('tar', ['-cf', '-', name], { cwd: repo }).stdout ?? '');
  }
  const variant = options.images === false ? 'no-images' : 'images';
  const cache = join(tmpdir(), `naksha-page-fixture-${hash.digest('hex').slice(0, 16)}-${variant}`);
  const ready = join(cache, '.ready');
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
      mkdirSync(cache, { recursive: true });
      cpSync(dir, cache, { recursive: true, dereference: false });
      writeFileSync(ready, 'ready');
    } catch (error) {
      rmSync(cache, { recursive: true, force: true });
      throw error;
    } finally {
      rmSync(dir, { recursive: true, force: true });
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
