import { CATEGORIES, type Category } from './categories.ts';
import type { CategoryFilters } from './category-filters.ts';

export interface DirectoryRow {
  id: string;
  category: Category;
  item: HTMLLIElement;
  button: HTMLButtonElement;
}

export function syncTextDirectory(
  filters: CategoryFilters,
  rows: Iterable<DirectoryRow>,
  empty: HTMLElement,
  selection: {
    row: DirectoryRow;
    details: HTMLElement;
    outsideList: HTMLElement;
    note: HTMLElement;
  } | undefined,
  openIds?: ReadonlySet<string>,
): void {
  let hasMatches = false;
  for (const { id, category, item } of rows) {
    item.hidden = !filters.isEnabled(category) || openIds?.has(id) === false;
    if (!item.hidden) hasMatches = true;
  }
  empty.hidden = hasMatches;
  const emptyMessage = openIds
    ? 'No places with known hours are open at this time in the selected categories.'
    : 'No places match your category filters.';
  if (empty.textContent !== emptyMessage) empty.textContent = emptyMessage;

  if (!selection) return;
  const { row, details, outsideList, note } = selection;
  if (row.item.hidden) {
    const reasons: string[] = [];
    if (!filters.isEnabled(row.category)) {
      reasons.push(`The ${CATEGORIES[row.category].label} category is hidden by your filters.`);
    }
    if (openIds?.has(row.id) === false) {
      reasons.push('This place has no matching opening hours for the selected time.');
    }
    note.textContent = reasons.join(' ');
    note.hidden = false;
    if (details.parentElement !== outsideList) outsideList.append(details);
  } else {
    note.hidden = true;
    if (details.parentElement !== row.item) row.button.after(details);
  }
}
