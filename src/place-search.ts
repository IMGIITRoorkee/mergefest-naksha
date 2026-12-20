import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import { findBuildings, findPlaces, normalizePlaceQuery } from './search.ts';
import { parseBuildings, type MappedBuilding } from './buildings.ts';
import { formatDigipin, parseDigipin } from './digipin.ts';

type Choice = { id: string; label: string; detail: string; choose: () => void; mapped?: boolean };

export interface BuildingSearch {
  load: () => Promise<unknown>;
  choose: (building: MappedBuilding) => void;
}

export function setUpPlaceSearch(
  input: HTMLInputElement,
  clearButton: HTMLButtonElement,
  list: HTMLUListElement,
  status: HTMLParagraphElement,
  places: readonly Place[],
  onChoose: (place: Place) => void,
  onChooseDigipin?: (code: string) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
  buildings?: BuildingSearch,
): void {
  let matches: Choice[] = [];
  let index: MappedBuilding[] = [];
  let loading = false;
  let options: HTMLElement[] = [];
  let activeIndex = -1;

  function syncClearButton(): void {
    clearButton.hidden = input.value.length === 0;
  }

  function closeResults(): void {
    matches = [];
    options = [];
    activeIndex = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    status.textContent = '';
  }

  function clear(): void {
    input.value = '';
    syncClearButton();
    closeResults();
    input.focus();
  }

  function choose(match: Choice): void {
    input.value = match.label;
    syncClearButton();
    closeResults();
    match.choose();
  }

  function choices(): Choice[] {
    const code = onChooseDigipin ? parseDigipin(input.value) : undefined;
    const digipin: Choice[] = code
      ? [{ id: 'place-result-digipin', label: formatDigipin(code), detail: 'DIGIPIN', choose: () => onChooseDigipin!(code) }]
      : [];
    return [
      ...digipin,
      ...findPlaces(places, input.value).map((place) => ({
        id: `place-result-${place.properties.id}`,
        label: getPlaceName(place),
        detail: CATEGORIES[place.properties.category].label,
        choose: () => onChoose(place),
      })),
      ...findBuildings(index, places, input.value).map(building => ({
        id: `building-result-${building.osm.replace('/', '-')}`,
        label: building.name,
        detail: building.osm,
        mapped: true,
        choose: () => buildings!.choose(building),
      })),
    ];
  }

  function showResults(): void {
    syncClearButton();
    closeResults();
    matches = choices();
    if (matches.length === 0) {
      if (normalizePlaceQuery(input.value)) {
        status.textContent = loading ? 'Searching mapped buildings…' : 'No matching places.';
      }
      return;
    }

    status.textContent = matches.length === 1 ? '1 match' : `${matches.length} matches`;
    let group: HTMLElement | undefined;
    for (const match of matches) {
      if (match.mapped && !group) {
        group = document.createElement('li');
        group.setAttribute('role', 'group');
        const heading = document.createElement('div');
        heading.textContent = 'Other mapped buildings';
        heading.setAttribute('aria-hidden', 'true');
        group.setAttribute('aria-label', heading.textContent);
        group.append(heading);
        list.append(group);
      }
      const option = document.createElement(match.mapped ? 'div' : 'li');
      option.id = match.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = match.label;
      const detail = document.createElement('span');
      detail.textContent = match.detail;
      option.append(detail);
      option.addEventListener('click', () => choose(match));
      options.push(option);
      (group ?? list).append(option);
    }
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  }

  syncClearButton();

  if (buildings) {
    input.addEventListener('focus', async () => {
      loading = true;
      try {
        index = parseBuildings(await buildings.load());
      } catch {
        index = [];
      }
      loading = false;
      if (list.hidden && !status.textContent) return;
      const active = activeIndex;
      showResults();
      if (options[active]) activate(active);
    }, { once: true });
  }

  function activate(index: number): void {
    options[activeIndex]?.setAttribute('aria-selected', 'false');
    activeIndex = index;
    const option = options[index]!;
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  // Keep focus on the combobox while a pointer interacts with results or the clear button.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('click', clear);
  input.addEventListener('input', showResults);
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if (event.key === 'Escape' && (!list.hidden || status.textContent)) {
      event.preventDefault();
      closeResults();
      return;
    }
    if (event.key === 'Enter' && !list.hidden) {
      const match = matches[Math.max(0, activeIndex)];
      if (match) {
        event.preventDefault();
        choose(match);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) showResults();
    if (matches.length === 0) return;

    event.preventDefault();
    if (event.key === 'ArrowDown') {
      activate((activeIndex + 1) % matches.length);
    } else {
      activate((Math.max(activeIndex, 0) + matches.length - 1) % matches.length);
    }
  });
}
