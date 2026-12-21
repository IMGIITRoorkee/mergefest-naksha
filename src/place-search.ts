import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import { findPlaces, normalizePlaceQuery } from './search.ts';
import { formatDigipin, parseDigipin } from './digipin.ts';
import { canShowAll, showAllLabel } from './search-results.ts';

/** One row in the results: a place, a spot typed as a DIGIPIN, or "Show all". */
type Choice = { id: string; label: string; detail: string; choose: () => void; showAll?: boolean };

/** For the map: show every match at once, and hear when that should stop. */
export interface ShowAllOnMap {
  /** False while the map can't show them, e.g. when only the list of places is on screen. */
  available(): boolean;
  show(places: Place[], query: string): void;
  /** A new search, a chosen place or Clear: the map goes back to normal. */
  reset(): void;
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
  showAllOnMap?: ShowAllOnMap,
  isPlaceVisible?: (place: Place) => boolean,
): { refresh: () => void } {
  let matches: Choice[] = [];
  let activeIndex = -1;

  function syncClearButton(): void {
    clearButton.hidden = input.value.length === 0;
  }

  function closeResults(): void {
    matches = [];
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
    showAllOnMap?.reset();
    input.focus();
  }

  function choose(place: Place): void {
    input.value = getPlaceName(place);
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    onChoose(place);
  }

  function chooseDigipin(code: string): void {
    input.value = formatDigipin(code);
    syncClearButton();
    closeResults();
    showAllOnMap?.reset();
    onChooseDigipin!(code);
  }

  function chooseAll(found: Place[]): void {
    const query = input.value;
    closeResults();
    showAllOnMap!.show(found, query);
  }

  function choices(): Choice[] {
    const code = onChooseDigipin ? parseDigipin(input.value) : undefined;
    const digipin: Choice[] = code
      ? [{ id: 'place-result-digipin', label: formatDigipin(code), detail: 'DIGIPIN', choose: () => chooseDigipin(code) }]
      : [];
    const pool = isPlaceVisible ? places.filter(isPlaceVisible) : places;
    const found = findPlaces(pool, input.value);
    const showAll: Choice[] = showAllOnMap?.available() && canShowAll(found)
      ? [{ id: 'place-result-show-all', label: showAllLabel(found.length), detail: '', choose: () => chooseAll(found), showAll: true }]
      : [];
    return [
      ...showAll,
      ...digipin,
      ...found.map((place) => ({
        id: `place-result-${place.properties.id}`,
        label: getPlaceName(place),
        detail: CATEGORIES[place.properties.category].label,
        choose: () => choose(place),
      })),
    ];
  }

  function showResults(): void {
    syncClearButton();
    closeResults();
    matches = choices();
    if (matches.length === 0) {
      if (normalizePlaceQuery(input.value)) status.textContent = 'No matching places.';
      return;
    }

    const count = matches.filter((match) => !match.showAll).length;
    status.textContent = count === 1 ? '1 match' : `${count} matches`;
    for (const match of matches) {
      const option = document.createElement('li');
      option.id = match.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = match.label;
      if (match.showAll) {
        option.className = 'place-result-show-all';
      } else {
        const detail = document.createElement('span');
        detail.textContent = match.detail;
        option.append(detail);
      }
      option.addEventListener('click', match.choose);
      list.append(option);
    }
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  }

  syncClearButton();

  // Keep focus on the combobox while a pointer interacts with results or the clear button.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('mousedown', (event) => event.preventDefault());
  clearButton.addEventListener('click', clear);
  input.addEventListener('input', () => {
    showAllOnMap?.reset();
    showResults();
  });
  input.addEventListener('blur', closeResults);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if (event.key === 'Escape' && (!list.hidden || status.textContent)) {
      event.preventDefault();
      closeResults();
      return;
    }
    if (event.key === 'Enter' && !list.hidden) {
      // Enter without picking a row still opens the first place, as it did
      // before "Show all" was added above it.
      const match = activeIndex >= 0 ? matches[activeIndex] : matches.find((choice) => !choice.showAll);
      if (match) {
        event.preventDefault();
        match.choose();
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) showResults();
    if (matches.length === 0) return;

    event.preventDefault();
    list.children[activeIndex]?.setAttribute('aria-selected', 'false');
    if (event.key === 'ArrowDown') {
      activeIndex = (activeIndex + 1) % matches.length;
    } else {
      activeIndex = (Math.max(activeIndex, 0) + matches.length - 1) % matches.length;
    }
    const option = list.children[activeIndex]!;
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  });

  return {
    refresh(): void {
      if (!normalizePlaceQuery(input.value)) return;
      const scroll = list.scrollTop;
      showResults();
      list.scrollTop = scroll;
    },
  };
}
