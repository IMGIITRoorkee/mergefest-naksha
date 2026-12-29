// Fails when a line on the page is only in English. New lines go in src/text-en.ts and src/text-hi.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseSync } from 'vite';

/** Names and short forms that are the same in both languages. */
const NAMES = /Naksha|DIGIPIN|OpenStreetMap|GitHub|WebGL2?|IIT Roorkee|IIT|IST|PNG|PDF/g;

/** Files whose words don't go on the page, or stay in English. */
const LEFT_OUT = new Set([
  'text-en.ts',
  'text-hi.ts',
  // The form for adding or correcting a place writes a GitHub issue, which is in English.
  'place-editor.ts',
  'place-draft.ts',
  'report-issue.ts',
  // The file that calendar apps open.
  'calendar.ts',
  // Labels that text-en.ts passes on, and that have their Hindi in text-hi.ts.
  'categories.ts',
  'building-use.ts',
]);

/** Values that code reads, and names of companies. */
const NOT_LINES = new Set([
  'Feature',
  'Point',
  'Polygon',
  'Noto Sans Medium',
  '700 16px "Noto Sans Devanagari"',
  "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Devanagari', sans-serif",
  'noopener noreferrer',
  'place dropped-pin-card',
  // Kinds of path, which text.pathKind and text.pathValue put into words.
  'Stairs',
  'Path',
  'Unknown',
  // On a gate without a name, next to the map's other labels, which are as OpenStreetMap has them.
  'Gate',
  // Read by the check of a preview, not by people.
  'The basemap tile availability check failed',
]);
const isMediaQuery = (words: string) => /^\([a-z-]+: \w+\)/.test(words);
const isSelector = (words: string) => /^input, |\[contenteditable/.test(words);
const isCredit = (words: string) => /^Imagery ©/.test(words);

/** True for "Close", "No places" and "3 cards", but not for "aria-label", "#map" or "GeoJSON". */
function looksLikeWords(value: string): boolean {
  const words = value.replace(NAMES, '');
  return /^\W*\p{Lu}\p{Ll}{2,}\W*$/u.test(words)
    || /(?<![\w#.[\]/=:-])\p{L}*\p{Ll}{2,}[,.…!?:]? +(\p{L}|0)/u.test(words)
    || /(^|\s)0? ?\p{Ll}{3,}[ .…]*$/u.test(words) && /^0?\s/.test(words);
}

type Node = { type: string; start: number; [key: string]: unknown };
const isNode = (value: unknown): value is Node => typeof (value as Node | null)?.type === 'string';

const nameOf = (source: string, node: unknown) => (isNode(node) ? source.slice(node.start, node.end as number) : '');

/** Whether the strings under this node can't be on the page: what developers see, comparisons, and names the browser defines. */
function isForCode(node: Node, source: string): boolean {
  switch (node.type) {
    case 'ImportDeclaration':
    case 'ExportAllDeclaration':
      return true;
    case 'BinaryExpression':
      return node.operator === '===' || node.operator === '!==';
    case 'NewExpression':
      return /Error$/.test(nameOf(source, node.callee));
    // The checks of the data files, for `npm run check-data`.
    case 'FunctionDeclaration':
      return /^(check[A-Z]|validate[A-Z]|venueClosedWarnings$|findDuplicatePlaces$|parseLandmarkModels$)/.test(nameOf(source, node.id));
    case 'CallExpression':
      return /^console\.|querySelector(All)?$|\.closest$|\.matches$/.test(nameOf(source, node.callee));
    default:
      return node.type.startsWith('TS') && node.type !== 'TSAsExpression' && node.type !== 'TSNonNullExpression'
        && node.type !== 'TSSatisfiesExpression';
  }
}

function englishLines(file: string, source: string): string[] {
  const found: string[] = [];
  const visit = (node: Node): void => {
    if (isForCode(node, source)) return;
    let words: string | undefined;
    if (node.type === 'Literal' && typeof node.value === 'string') words = node.value;
    // "0" stands for each value that is filled in.
    if (node.type === 'TemplateLiteral') words = (node.quasis as { value: { cooked: string } }[]).map((part) => part.value.cooked).join('0');
    const skip = !words || NOT_LINES.has(words) || isMediaQuery(words) || isSelector(words) || isCredit(words);
    if (!skip && !/^\s*</.test(words!) && looksLikeWords(words!)) found.push(`${file}:${source.slice(0, node.start).split('\n').length} ${words}`);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'key' && !node.computed) continue;
      for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) visit(child);
    }
  };
  const { program, errors } = parseSync(file, source);
  assert.deepEqual(errors, []);
  visit(program as unknown as Node);
  return found;
}

/** Lines in a page's HTML that don't say which key has their Hindi. */
function englishHtml(file: string, source: string): string[] {
  // The names of keys are as they are on the keyboard. The rest isn't on the page. Blanked out, so the line numbers stay right.
  const html = source.replace(/<!--[^]*?-->|<(script|style|title|kbd)\b[^]*?<\/\1>/g, (part) => part.replace(/[^\n]/g, ' '));
  const at = (index: number) => `${file}:${html.slice(0, index).split('\n').length}`;
  const found: string[] = [];
  for (const { 0: tag, 1: attributes, 2: text, index } of html.matchAll(/<\/?[a-z][\w-]*((?:"[^"]*"|[^>"])*)>([^<]*)/g)) {
    const words = text!.replaceAll(/&\w+;/g, '').replace(NAMES, '').trim();
    // Hindi letters are the language button's name.
    if (/[a-z]{2,}/i.test(words) && !attributes!.includes('data-text=')) found.push(`${at(index)} ${text!.trim()}`);
    for (const [, name, value] of attributes!.matchAll(/ (aria-label|placeholder|title|alt)="([^"]+)"/g)) {
      const key = name === 'placeholder' ? 'data-placeholder=' : 'data-label=';
      if (/[a-z]{2,}/i.test(value!.replace(NAMES, '')) && !tag.includes(key)) found.push(`${at(index)} ${value}`);
    }
  }
  return found;
}

const HELP = 'Put these lines in src/text-en.ts and src/text-hi.ts, and show them with say() or data-text';

test('every line the code shows has Hindi', () => {
  const files = readdirSync('src').filter((file) => file.endsWith('.ts') && !LEFT_OUT.has(file));
  assert.ok(files.length > 50);
  assert.deepEqual(files.flatMap((file) => englishLines(file, readFileSync(`src/${file}`, 'utf8'))), [], HELP);
});

test('every line in the pages has Hindi', () => {
  for (const file of ['index.html', 'cards.html']) {
    assert.deepEqual(englishHtml(file, readFileSync(file, 'utf8')), [], HELP);
  }
});

test('a new line that is only in English is found', () => {
  const code = [
    "button.textContent = 'Close';",
    "status.textContent = `Saved ${name}.`;",
    "note.textContent = `${count} places`;",
    "map.on('error', () => show('No map here.'));",
    "button.setAttribute('aria-label', 'Zoom in');",
  ];
  for (const line of code) assert.equal(englishLines('new.ts', line).length, 1, line);
  const html = ['<p>No places</p>', '<button aria-label="Close" data-text="close">×</button>', '<input placeholder="Search" />'];
  for (const line of html) assert.equal(englishHtml('new.html', line).length, 1, line);
});

test('names, code and lines from the text files are left alone', () => {
  const code = [
    "say(button, (text) => text.close);",
    "element.className = 'place-list open';",
    "document.querySelector('#map button');",
    "throw new Error('No such place');",
    "if (kind === 'Path') show();",
    "link.textContent = 'OpenStreetMap';",
  ];
  for (const line of code) assert.deepEqual(englishLines('new.ts', line), [], line);
  const html = ['<p data-text="noPlaces">No places</p>', '<button>हिन्दी</button>', '<!-- Close the list -->', '<a aria-label="GitHub">GitHub</a>'];
  for (const line of html) assert.deepEqual(englishHtml('new.html', line), [], line);
});
