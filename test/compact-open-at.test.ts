import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function compactGridRow(css: string, selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(escaped + '\\s*\\{[^}]*grid-row:\\s*(\\d+)'));
  assert.ok(match, 'Expected ' + selector + ' to specify an explicit grid-row in src/style.css');
  return Number(match[1]);
}

describe('compact open-at layout and form constraints', () => {
  it('stacks picker, banner, and note strictly above #title-panel in .compact mode without row collisions', () => {
    const css = fs.readFileSync('src/style.css', 'utf8');
    const searchRow = compactGridRow(css, '.compact .place-search');
    const savedRow = compactGridRow(css, '.compact .saved-places');
    const pickerRow = compactGridRow(css, '.compact .open-at-picker');
    const bannerRow = compactGridRow(css, '.compact .open-at-banner');
    const noteRow = compactGridRow(css, '.compact .open-now-note');
    const panelRow = compactGridRow(css, '.compact #title-panel:not([hidden])');

    assert.ok(searchRow < savedRow, 'search box must sit above saved-places chips');
    assert.ok(savedRow < pickerRow, 'saved-places chips must sit above open-at-picker');
    assert.ok(pickerRow < bannerRow, 'open-at-picker must sit above open-at-banner');
    assert.ok(bannerRow < noteRow, 'open-at-banner must sit above open-now-note');
    assert.ok(noteRow < panelRow, 'open-now-note must sit strictly above More (#title-panel)');
  });

  it('marks #open-at-input as required in index.html', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.match(html, /<input[^>]*id="open-at-input"[^>]*\brequired\b[^>]*>/);
  });
});
