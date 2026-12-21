import { CATEGORIES, type Category } from './categories.ts';
import type { CategoryFilters } from './category-filters.ts';

export interface DirectoryRow {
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
): void {
  let hasMatches = false;
  for (const { category, item } of rows) {
    item.hidden = !filters.isEnabled(category);
    if (!item.hidden) hasMatches = true;
  }
  empty.hidden = hasMatches;

  if (!selection) return;
  const { row, details, outsideList, note } = selection;
  if (row.item.hidden) {
    note.textContent = `The ${CATEGORIES[row.category].label} category is hidden by your filters.`;
    note.hidden = false;
    if (details.parentElement !== outsideList) outsideList.append(details);
  } else {
    note.hidden = true;
    if (details.parentElement !== row.item) row.button.after(details);
  }
}
