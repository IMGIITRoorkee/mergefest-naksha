import { CATEGORIES } from './categories.ts';
import type { Place } from './places.ts';
import { findPlaces, normalizePlaceQuery } from './search.ts';
import { formatDigipin, parseDigipin } from './digipin.ts';

/** One row in the results: a place, or a spot typed as a DIGIPIN. */
type Choice = { id: string; label: string; detail: string; choose: () => void };

export function setUpPlaceSearch(
  input: HTMLInputElement,
  clearButton: HTMLButtonElement,
  list: HTMLUListElement,
  status: HTMLParagraphElement,
  places: readonly Place[],
  onChoose: (place: Place) => void,
  onChooseDigipin?: (code: string) => void,
  getPlaceName: (place: Place) => string = (place) => place.properties.name,
): void {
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
    input.focus();
  }

  function choose(place: Place): void {
    input.value = getPlaceName(place);
    syncClearButton();
    closeResults();
    onChoose(place);
  }

  function chooseDigipin(code: string): void {
    input.value = formatDigipin(code);
    syncClearButton();
    closeResults();
    onChooseDigipin!(code);
  }

  function choices(): Choice[] {
    const code = onChooseDigipin ? parseDigipin(input.value) : undefined;
    const digipin: Choice[] = code
      ? [{ id: 'place-result-digipin', label: formatDigipin(code), detail: 'DIGIPIN', choose: () => chooseDigipin(code) }]
      : [];
    return [
      ...digipin,
      ...findPlaces(places, input.value).map((place) => ({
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

    status.textContent = matches.length === 1 ? '1 match' : `${matches.length} matches`;
    for (const match of matches) {
      const option = document.createElement('li');
      option.id = match.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = match.label;
      const detail = document.createElement('span');
      detail.textContent = match.detail;
      option.append(detail);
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
}
