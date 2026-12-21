import data from '../data/getting-here.json';
import './getting-here.css';
import {
  describeSource,
  formatDay,
  lastChecked,
  mapLink,
  type Fact,
  type GettingHere,
  type Route,
} from './getting-here.ts';

// The data is checked by `npm run check-data`, so this trusts its shape.
const page = data as unknown as GettingHere;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Where a fact comes from, so that nothing on the page is a bare claim. */
function sourceLine(fact: Fact): HTMLElement {
  const line = element('small', 'source');
  if (!fact.source) {
    line.textContent = 'Source needed';
    return line;
  }
  const { label, url } = describeSource(fact.source);
  if (!url) {
    line.textContent = label;
    return line;
  }
  const link = element('a', undefined, label);
  link.href = url;
  link.rel = 'noopener noreferrer';
  line.append(link);
  return line;
}

function factItem(fact: Fact): HTMLElement {
  const item = element('div', 'fact');
  item.append(element('span', 'fact-text', fact.text), sourceLine(fact));
  return item;
}

function sectionFor(route: Route): HTMLElement {
  const section = element('section', 'route');
  section.id = route.id;
  section.setAttribute('aria-labelledby', `${route.id}-title`);

  const heading = element('h2');
  heading.id = `${route.id}-title`;
  const anchor = element('a', 'anchor', route.title);
  anchor.href = `#${route.id}`;
  heading.append(anchor);

  const facts = element('dl', 'facts');
  const rows: [string, Fact][] = [
    ['How long', route.time],
    ['Roughly what it costs', route.cost],
    ['Which gate', route.gateAdvice],
  ];
  for (const [label, fact] of rows) {
    const row = element('div', 'row');
    const term = element('dt', undefined, label);
    const detail = element('dd');
    detail.append(factItem(fact));
    row.append(term, detail);
    facts.append(row);
  }

  const tipsHeading = element('h3', undefined, 'Tips from campus');
  const tips = element('ul', 'tips');
  for (const tip of route.tips) {
    const item = element('li');
    item.append(factItem(tip));
    tips.append(item);
  }

  const actions = element('p', 'actions');
  const show = element('a', 'button', 'Show on map');
  show.href = mapLink(import.meta.env.BASE_URL, route.gate);
  const copy = element('button', undefined, 'Copy link to this section');
  copy.type = 'button';
  copy.addEventListener('click', () => copyLink(route.id));
  actions.append(show, copy);

  section.append(heading, facts, tipsHeading, tips, actions);
  return section;
}

async function copyLink(id: string): Promise<void> {
  const url = `${location.origin}${location.pathname}#${id}`;
  const status = document.querySelector<HTMLElement>('#copy-status')!;
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = 'Link copied.';
  } catch {
    // No clipboard (an old browser, or no permission): the address bar has the link.
    location.hash = id;
    status.textContent = 'Copy the link from the address bar.';
  }
  setTimeout(() => (status.textContent = ''), 3000);
}

/** The sections are made here, after the browser has already tried to jump to #id. */
function scrollToHash(): void {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id) document.getElementById(id)?.scrollIntoView();
}

const checked = lastChecked(page);
document.querySelector('#last-checked')!.textContent = checked
  ? `Last checked ${formatDay(checked)}`
  : 'Not checked yet';

const nav = document.querySelector('#sections')!;
const list = element('ul');
const routes = document.querySelector('#routes')!;
for (const route of page.routes) {
  const item = element('li');
  const link = element('a', undefined, route.title);
  link.href = `#${route.id}`;
  item.append(link);
  list.append(item);
  routes.append(sectionFor(route));
}
nav.append(list);

scrollToHash();
addEventListener('hashchange', scrollToHash);
