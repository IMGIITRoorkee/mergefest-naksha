import { CATEGORIES } from './categories.ts';
import { groupPlaces, type ListedBuilding, type ListedPlace, type Place } from './places.ts';
import { OTHER_BUILDINGS } from './print-index.ts';
import { langOf } from './text.ts';

function addOption(parent: HTMLElement, text: string): { input: HTMLInputElement; labelText: Text } {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.className = 'category-filter-checkbox';
  const labelText = document.createTextNode(text);
  label.append(input, labelText);
  parent.append(label);
  return { input, labelText };
}

// A category and Select all both reflect the state of their individual places.
function linkGroup(toggle: HTMLInputElement, children: HTMLInputElement[]): () => void {
  toggle.addEventListener('change', () => {
    for (const child of children) child.checked = toggle.checked;
  });
  return () => {
    const count = children.filter((child) => child.checked).length;
    toggle.checked = count > 0 && count === children.length;
    toggle.indeterminate = count > 0 && count < children.length;
  };
}

export function createPrintPicker(
  places: Place[],
  onPrint: (ids: Set<string>) => void,
  placeLabel: (place: ListedPlace) => string = (place) => place.properties.name,
  getFilteredIds?: () => ReadonlySet<string> | undefined,
): (selectedIds?: ReadonlySet<string>, buildings?: ListedBuilding[], note?: string) => void {
  const dialog = document.querySelector<HTMLDialogElement>('#print-picker')!;
  const all = dialog.querySelector('input')!;
  const matchFilters = dialog.querySelector<HTMLButtonElement>('.print-match-filters');
  const cancel = dialog.querySelector<HTMLButtonElement>('.print-cancel') ?? dialog.querySelector<HTMLButtonElement>('button')!;
  const list = dialog.querySelector<HTMLElement>('.print-options')!;
  const count = dialog.querySelector('output')!;
  const print = dialog.querySelector<HTMLButtonElement>('.print-confirm')!;
  const inputs: HTMLInputElement[] = [];
  const optionRows: { place: Place; labelText: Text }[] = [];
  let filteredIds: ReadonlySet<string> | undefined;
  let note = '';
  // The list's buildings that aren't in the directory. Made again each time, as only some lists have them.
  let others: { group: HTMLElement; count: number; update: () => void } | undefined;
  const updates = groupPlaces(places).map(({ category, places }) => {
    const { label, color, darkColor } = CATEGORIES[category];
    const group = document.createElement('div');
    const { input: toggle } = addOption(group, label);
    const heading = toggle.parentElement!;
    heading.className = 'legend-item';
    heading.style.setProperty('--dot-light', color);
    heading.style.setProperty('--dot-dark', darkColor);
    const children = places.map((place) => {
      const { input, labelText } = addOption(group, placeLabel(place));
      input.value = place.properties.id;
      optionRows.push({ place, labelText });
      return input;
    });
    list.append(group);
    inputs.push(...children);
    return linkGroup(toggle, children);
  });
  updates.push(linkGroup(all, inputs));

  function showOthers(buildings: ListedBuilding[]): void {
    if (others) {
      others.group.remove();
      inputs.length -= others.count;
      others = undefined;
    }
    if (!buildings.length) return;
    const group = document.createElement('div');
    const { input: toggle } = addOption(group, OTHER_BUILDINGS);
    toggle.parentElement!.className = 'legend-item';
    const children = buildings.map((building) => {
      const { input } = addOption(group, placeLabel(building));
      input.value = building.properties.id;
      return input;
    });
    list.append(group);
    inputs.push(...children);
    others = { group, count: children.length, update: linkGroup(toggle, children) };
  }

  function sync(): void {
    others?.update();
    for (const update of updates) update();
    const n = inputs.filter((input) => input.checked).length;
    count.textContent = n + (n === 1 ? ' place selected' : ' places selected') + note;
    print.disabled = n === 0;
  }

  dialog.addEventListener('change', sync);
  cancel.addEventListener('click', () => dialog.close());
  matchFilters?.addEventListener('click', () => {
    if (!filteredIds) return;
    for (const input of inputs) input.checked = filteredIds.has(input.value);
    sync();
  });
  print.addEventListener('click', () => {
    const ids = new Set(inputs.filter((input) => input.checked).map((input) => input.value));
    dialog.close();
    onPrint(ids);
  });

  return (selectedIds, buildings = [], newNote = '') => {
    if (dialog.open) return;
    note = newNote;
    showOthers(buildings);
    for (const { place, labelText } of optionRows) {
      labelText.data = placeLabel(place);
      if (labelText.parentElement) labelText.parentElement.lang = langOf(labelText.data);
    }
    filteredIds = getFilteredIds?.();
    if (matchFilters) {
      if (filteredIds) {
        const visibleCount = inputs.filter((input) => filteredIds!.has(input.value)).length;
        matchFilters.hidden = false;
        matchFilters.disabled = visibleCount === 0;
        matchFilters.textContent = `Match current filters (${visibleCount})`;
      } else {
        matchFilters.hidden = true;
        matchFilters.disabled = false;
      }
    }
    for (const input of inputs) input.checked = selectedIds ? selectedIds.has(input.value) : true;
    sync();
    dialog.showModal();
    list.scrollTop = 0;
  };
}
