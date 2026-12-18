import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function buildFixture(): string {
  const repo = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'naksha-test-build-'));
  for (const name of ['scripts', 'src', 'data', 'index.html', 'vite.config.ts', 'public', '.place-image-cache']) {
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
  };
  try {
    for (const [script, args] of [
      ['node_modules/vite/bin/vite.js', ['build']],
      ['scripts/build-place-pages.ts', []],
    ] as const) {
      const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 120_000 });
      if (result.status !== 0) throw new Error(`Fixture build failed:\n${result.stdout}\n${result.stderr}`);
    }
    return dir;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

export function removeFixture(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
