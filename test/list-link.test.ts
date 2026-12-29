import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinFromHash } from '../src/dropped-pin.ts';
import { resolveEventLink } from '../src/event-link.ts';
import { formatListHash, listCardsUrl, listLinkProblem, listNoteText, listShareUrl, resolveListLink } from '../src/list-link.ts';
import { resolvePlaceId } from '../src/place-ids.ts';
import { parsePlaceId } from '../src/place-link.ts';
import { en } from '../src/text-en.ts';

const active = new Set(['main-building', 'central-library', 'sbi']);
const retired = { 'old-library': 'central-library', demolished: { reason: 'Gone' } };
const resolve = (id: string) => resolvePlaceId(id, active, retired);

test('builds a readable link with only the name and place ids', () => {
  const hash = '#list=First%20week%20on%20campus/main-building,central-library,sbi';
  assert.equal(formatListHash('First week on campus', ['main-building', 'central-library', 'sbi']), hash);
  // The type leaves `search` out, but a real Location has the sharer's preview in it.
  const location = { origin: 'https://example.org', pathname: '/mergefest-naksha/pr-12/', search: '?time=2026-12-21T02:00' };
  assert.equal(listShareUrl(location, 'Banks', ['sbi']), 'https://example.org/mergefest-naksha/pr-12/#list=Banks/sbi');
});

test('a list shared from a place page links to the map instead of that place', () => {
  for (const pathname of ['/naksha/place/sbi/', '/naksha/place/sbi']) {
    assert.equal(listShareUrl({ origin: 'https://example.org', pathname }, 'Banks', ['sbi']), 'https://example.org/naksha/#list=Banks/sbi');
  }
});

test('listCardsUrl builds a cards.html link from root, preview subpath, place page, or html page', () => {
  assert.equal(
    listCardsUrl({ origin: 'https://example.org', pathname: '/' }, 'First week', ['sbi', 'main-building']),
    'https://example.org/cards.html#list=First%20week/sbi,main-building',
  );
  assert.equal(
    listCardsUrl({ origin: 'https://example.org', pathname: '/mergefest-naksha/pr-12/' }, 'Banks', ['sbi']),
    'https://example.org/mergefest-naksha/pr-12/cards.html#list=Banks/sbi',
  );
  assert.equal(
    listCardsUrl({ origin: 'https://example.org', pathname: '/naksha/place/sbi/' }, 'Banks', ['sbi']),
    'https://example.org/naksha/cards.html#list=Banks/sbi',
  );
  assert.equal(
    listCardsUrl({ origin: 'https://example.org', pathname: '/naksha/index.html' }, 'Banks', ['sbi']),
    'https://example.org/naksha/cards.html#list=Banks/sbi',
  );
});

test('names survive the round trip through a URL', () => {
  for (const name of ['Food / chai, snacks', 'पहला हफ़्ता 🎓👩‍🎓', '100% #1? "A&B" + (new)', '///', ',,,', 'a%2Fb']) {
    const { hash } = new URL(listShareUrl({ origin: 'https://example.org', pathname: '/' }, name, ['sbi', 'main-building']));
    assert.deepEqual(resolveListLink(hash, resolve), {
      list: { name, placeIds: ['sbi', 'main-building'], skipped: 0 },
    });
  }
});

test('reads links that an app has unescaped or escaped further', () => {
  const list = { name: 'Food / chai, snacks', placeIds: ['sbi', 'main-building'], skipped: 0 };
  assert.deepEqual(resolveListLink('#list=Food / chai, snacks/sbi,main-building', resolve), { list });
  assert.deepEqual(resolveListLink('#list=Food%20%2F%20chai%2C%20snacks/sbi%2Cmain-building', resolve), { list });
});

test('follows renamed places, skips and counts missing ones, and drops repeats', () => {
  assert.deepEqual(resolveListLink('#list=Trip/old-library,demolished,sbi,unknown,central-library,sbi,unknown', resolve), {
    list: { name: 'Trip', placeIds: ['central-library', 'sbi'], skipped: 2 },
  });
});

test('a damaged link or one with no places left says so', () => {
  for (const hash of ['#list=', '#list=Trip', '#list=Trip/', '#list=/sbi', '#list=%20/sbi', '#list=%E0%A4%A/sbi', '#list=Trip/,,']) {
    const link = resolveListLink(hash, resolve);
    assert.deepEqual(link, {}, hash);
    assert.match(listLinkProblem(link?.list)!(en), /incomplete/);
  }
  const gone = resolveListLink('#list=Trip/demolished,unknown', resolve)!.list!;
  assert.deepEqual(gone, { name: 'Trip', placeIds: [], skipped: 2 });
  assert.match(listLinkProblem(gone)!(en), /None of the places in "Trip"/);
  assert.equal(listLinkProblem({ name: 'Trip', placeIds: ['sbi'], skipped: 1 }), undefined);
});

test('buildings outside the directory survive the round trip, also when an app unescapes the link', () => {
  const placeIds = ['sbi', 'building/way/12', 'building/relation/7', 'main-building'];
  const any = (id: string) => id;
  for (const name of ['First week', 'Food / chai, snacks', 'building/way']) {
    const list = { name, placeIds, skipped: 0 };
    const hash = formatListHash(name, placeIds);
    assert.deepEqual(resolveListLink(hash, any), { list });
    assert.deepEqual(resolveListLink(decodeURIComponent(hash), any), { list }, name);
  }
  assert.deepEqual(resolveListLink('#list=Trip/building/way/12', any), { list: { name: 'Trip', placeIds: ['building/way/12'], skipped: 0 } });
});

test('list links are separate from place, pin and event links', () => {
  const hash = formatListHash('Banks', ['sbi']);
  assert.equal(parsePlaceId(hash), undefined);
  assert.equal(pinFromHash(hash), undefined);
  assert.equal(resolveEventLink(hash, []), undefined);
  for (const other of ['', '#sbi', '#pin=39J-49L-L8T4', '#event=list=']) assert.equal(resolveListLink(other, resolve), undefined);
});

test('the note counts the places, and those hidden or skipped', () => {
  const list = { name: 'Trip', placeIds: ['sbi', 'main-building'], skipped: 0 };
  assert.equal(listNoteText(list), 'Trip · 2 places');
  assert.equal(listNoteText(list, 1), 'Trip · 2 places · 1 hidden by your filters');
  assert.equal(listNoteText({ ...list, placeIds: ['sbi'], skipped: 1 }), 'Trip · 1 place · 1 place skipped, no longer on the map');
  assert.equal(listNoteText({ ...list, skipped: 3 }, 0), 'Trip · 2 places · 2 hidden by your filters · 3 places skipped, no longer on the map');
});

test('the note says when buildings are still loading or could not load, and does not call them hidden or gone', () => {
  const list = { name: 'Trip', placeIds: ['sbi', 'building/way/12', 'building/way/13'], skipped: 0 };
  assert.equal(listNoteText(list, 1, 1), 'Trip · 3 places · loading 2 more…');
  assert.equal(listNoteText({ ...list, failed: true }, 0, 1), "Trip · 3 places · 2 couldn't load, open the list again to retry · 1 hidden by your filters");
});
