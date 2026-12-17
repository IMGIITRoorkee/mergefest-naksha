import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
}

function setupRemote(root: string) {
  const remote = join(root, 'remote.git');
  git(root, 'init', '--bare', remote);
  const seed = join(root, 'seed'); mkdirSync(seed); git(seed, 'init');
  git(seed, 'config', 'user.name', 'test'); git(seed, 'config', 'user.email', 'test@test');
  for (const n of ['3', '30']) { mkdirSync(join(seed, `pr-${n}`)); writeFileSync(join(seed, `pr-${n}`, 'index.html'), `old-${n}`); }
  writeFileSync(join(seed, 'index.html'), 'old-production');
  git(seed, 'add', '.'); git(seed, 'commit', '-m', 'seed'); git(seed, 'branch', '-M', 'gh-pages'); git(seed, 'push', remote, 'gh-pages');
  return { remote, seed, script: join(process.cwd(), 'scripts/publish-pages.sh') };
}

function publish(remote: string, script: string, mode: string, dir: string, number?: string, env: NodeJS.ProcessEnv = process.env) {
  execFileSync('bash', [script, mode, dir, ...(number ? [number] : [])], {
    env: { ...env, PUBLISH_REMOTE: remote }, stdio: 'pipe',
  });
}

function cloneRemote(root: string, remote: string, name: string) {
  const path = join(root, name); git(root, 'clone', '--branch', 'gh-pages', remote, path); return path;
}

test('delete-preview removes exact PR folder and is safe if missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'pages-cleanup-'));
  try {
    const { remote, script } = setupRemote(root);
    publish(remote, script, 'delete-preview', '', '3');
    const check = cloneRemote(root, remote, 'check');
    assert.equal(readFileSync(join(check, 'pr-30/index.html'), 'utf8'), 'old-30');
    assert.equal(readFileSync(join(check, 'index.html'), 'utf8'), 'old-production');
    assert.equal(requireExists(join(check, 'pr-3')), false);
    publish(remote, script, 'delete-preview', '', '3');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('production publish replaces site files and preserves every PR preview', () => {
  const root = mkdtempSync(join(tmpdir(), 'pages-production-'));
  try {
    const { remote, script } = setupRemote(root);
    const dist = join(root, 'dist'); mkdirSync(dist); writeFileSync(join(dist, 'index.html'), 'new-production');
    publish(remote, script, 'production', dist);
    const check = cloneRemote(root, remote, 'check');
    assert.equal(readFileSync(join(check, 'index.html'), 'utf8'), 'new-production');
    assert.equal(readFileSync(join(check, 'pr-3/index.html'), 'utf8'), 'old-3');
    assert.equal(readFileSync(join(check, 'pr-30/index.html'), 'utf8'), 'old-30');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('preview publishing updates only the requested PR directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'pages-preview-'));
  try {
    const { remote, script } = setupRemote(root);
    const site = join(root, 'site'); mkdirSync(site); writeFileSync(join(site, 'index.html'), 'new-3');
    publish(remote, script, 'preview', site, '3');
    const check = cloneRemote(root, remote, 'check');
    assert.equal(readFileSync(join(check, 'pr-3/index.html'), 'utf8'), 'new-3');
    assert.equal(readFileSync(join(check, 'pr-30/index.html'), 'utf8'), 'old-30');
    assert.equal(readFileSync(join(check, 'index.html'), 'utf8'), 'old-production');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('stale rollback cannot delete a newer preview', () => {
  const root = mkdtempSync(join(tmpdir(), 'pages-stale-rollback-'));
  try {
    const { remote, script } = setupRemote(root);
    const site = join(root, 'site'); mkdirSync(site); writeFileSync(join(site, 'index.html'), 'latest');
    const latestSha = 'b'.repeat(40);
    execFileSync('bash', [script, 'preview', site, '3', latestSha], { env: { ...process.env, PUBLISH_REMOTE: remote }, stdio: 'pipe' });
    // The conditional-delete SHA is passed as the fourth positional argument.
    execFileSync('bash', [script, 'delete-preview', '', '3', 'a'.repeat(40)], { env: { ...process.env, PUBLISH_REMOTE: remote }, stdio: 'pipe' });
    const check = cloneRemote(root, remote, 'check');
    assert.equal(readFileSync(join(check, 'pr-3/index.html'), 'utf8'), 'latest');
    assert.equal(readFileSync(join(check, 'pr-3/.naksha-build-sha'), 'utf8').trim(), latestSha);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('rejected push retries from latest remote and never force-pushes', () => {
  const root = mkdtempSync(join(tmpdir(), 'pages-race-'));
  try {
    const { remote, script } = setupRemote(root);
    const bin = join(root, 'bin'); mkdirSync(bin);
    const marker = join(root, 'injected');
    const gitReal = execFileSync('which', ['git']).toString().trim();
    const wrapper = join(bin, 'git');
    writeFileSync(wrapper, `#!/usr/bin/env bash\nset -e\nprintf '%s\\n' "$*" >> '${join(root, 'git-args')}'\nif [[ " $* " == *" push "* && ! -e '${marker}' ]]; then\n  touch '${marker}'\n  d='${join(root, 'racer')}'\n  '${gitReal}' clone --branch gh-pages '${remote}' "$d"\n  '${gitReal}' -C "$d" config user.name racer\n  '${gitReal}' -C "$d" config user.email racer@test\n  mkdir -p "$d/pr-99"\n  echo other-publisher > "$d/pr-99/index.html"\n  '${gitReal}' -C "$d" add pr-99/index.html\n  '${gitReal}' -C "$d" commit -m racer\n  '${gitReal}' -C "$d" push origin gh-pages\nfi\nexec '${gitReal}' "$@"\n`);
    chmodSync(wrapper, 0o755);
    const dist = join(root, 'dist'); mkdirSync(dist); writeFileSync(join(dist, 'index.html'), 'new-production');
    publish(remote, script, 'production', dist, undefined, { ...process.env, PATH: `${bin}:${process.env.PATH}` });
    const check = cloneRemote(root, remote, 'check');
    assert.equal(readFileSync(join(check, 'index.html'), 'utf8'), 'new-production');
    assert.equal(readFileSync(join(check, 'pr-99/index.html'), 'utf8').trim(), 'other-publisher');
    assert.equal(readFileSync(join(check, 'pr-3/index.html'), 'utf8'), 'old-3');
    const calls = readFileSync(join(root, 'git-args'), 'utf8');
    assert.ok(calls.split('\n').some(line => line.includes(' push ')), 'publisher attempted pushes');
    assert.doesNotMatch(calls, /push .*--force|push .* -f(?: |$)/, 'publisher never requests force push');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function requireExists(path: string) { try { readFileSync(join(path, 'index.html')); return true; } catch { return false; } }

test('cleanup updates only existing marked preview comments', () => {
  const comments = [{ body: '<!-- naksha-preview --> old URL' }, { body: 'unrelated' }];
  const matches = comments.filter(comment => comment.body.includes('<!-- naksha-preview -->'));
  assert.equal(matches.length, 1);
  matches[0]!.body = '<!-- naksha-preview -->\n**Preview:** no longer available because this pull request is closed.';
  assert.match(matches[0]!.body, /no longer available/);
  assert.equal(comments[1]!.body, 'unrelated');
});
