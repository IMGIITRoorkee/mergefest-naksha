import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateSlugs, escapeHtml, retiredPageHtml } from '../scripts/place-page-html.ts';

test('escapes HTML text and attribute delimiters, quotes, apostrophes and Unicode safely',()=>{
  assert.equal(escapeHtml(`A & B <"x"> 'क'`),'A &amp; B &lt;&quot;x&quot;&gt; &#39;क&#39;');
});

test('allocates deterministic unique slugs for duplicates and suffix collisions',()=>{
  const input=['place','place','place-2','place'];
  const first=allocateSlugs(input);
  assert.deepEqual(first,['place-2','place-3','place-2-2','place-4']);
  assert.equal(new Set(first).size,input.length);
  assert.deepEqual(allocateSlugs(input),first);
});

test('retired ids render replacement redirects or removal pages with a map link',()=>{
  const renamed=retiredPageHtml('new-place','/mergefest-naksha/pr-12/');
  assert.match(renamed,/http-equiv="refresh"/);
  assert.match(renamed,/href="\/mergefest-naksha\/pr-12\/place\/new-place\//);
  assert.match(renamed,/<meta name="robots" content="noindex,follow">/);
  assert.match(renamed,/<meta name="description" content="This place has moved/);
  const removed=retiredPageHtml({reason:'Moved <elsewhere> & closed'},'/map/');
  assert.match(removed,/Moved &lt;elsewhere&gt; &amp; closed/);
  assert.match(removed,/<meta name="description" content="Moved &lt;elsewhere&gt; &amp; closed">/);
  assert.match(removed,/href="\/map\/"/);
});
