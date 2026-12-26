import { say } from './text.ts';
import type { Category } from './categories.ts';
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
  say(empty, (text) => (openIds ? text.noneOpenInCategories : text.noneInCategories));

  if (!selection) return;
  const { row, details, outsideList, note } = selection;
  if (row.item.hidden) {
    const hidden = !filters.isEnabled(row.category);
    const notOpen = openIds?.has(row.id) === false;
    say(note, (text) => [
      ...(hidden ? [text.categoryHidden(text.category(row.category))] : []),
      ...(notOpen ? [text.notOpenThen] : []),
    ].join(' '));
    note.hidden = false;
    if (details.parentElement !== outsideList) outsideList.append(details);
  } else {
    note.hidden = true;
    if (details.parentElement !== row.item) row.button.after(details);
  }
}
